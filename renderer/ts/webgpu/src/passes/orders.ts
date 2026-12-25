// The order lines on the GPU (shaders/order.wgsl): a quad per
// segment, alpha blended over everything (no depth test, none written).
import { ORDER_SEGMENTS, type OrderLines, SEGMENT_FLOATS } from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";
import { ORDER_SHADER } from "../shaders/wgsl.ts";
import { LaterGroup } from "./later-group.ts";
import { ALPHA_BLEND, type PipelineSpec } from "./pipeline.ts";

export const ORDER_PIPELINE: PipelineSpec = {
  code: ORDER_SHADER,
  blend: ALPHA_BLEND,
  depthCompare: "always",
};

export class OrdersGpu {
  /** How many segments were uploaded (the minimap draws them too). */
  count = 0;
  private readonly device: GPUDevice;
  readonly segments: GPUBuffer;
  private readonly group: LaterGroup;

  constructor(device: GPUDevice, pipeline: () => GPURenderPipeline | null, uniforms: GPUBuffer) {
    this.device = device;
    this.segments = gpuBuffer(device, ORDER_SEGMENTS * SEGMENT_FLOATS * 4, GPUBufferUsage.STORAGE);
    this.group = new LaterGroup(device, pipeline, () => [uniforms, this.segments]);
  }

  upload(orders: OrderLines): void {
    this.count = orders.count;
    if (this.count > 0)
      this.device.queue.writeBuffer(this.segments, 0, orders.data, 0, this.count * SEGMENT_FLOATS);
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.count > 0 && this.group.set(pass)) pass.draw(6, this.count);
  }
}
