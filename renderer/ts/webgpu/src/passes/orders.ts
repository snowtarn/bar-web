// The order lines on the GPU (shaders/order.wgsl): a quad per
// segment, alpha blended over everything (no depth test, none written).
import { ORDER_SEGMENTS, type OrderLines, SEGMENT_FLOATS } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import { ORDER_SHADER } from "../shaders/wgsl.ts";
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
  private readonly pipeline: GPURenderPipeline;
  private readonly group: GPUBindGroup;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, uniforms: GPUBuffer) {
    this.device = device;
    this.segments = gpuBuffer(device, ORDER_SEGMENTS * SEGMENT_FLOATS * 4, GPUBufferUsage.STORAGE);
    this.pipeline = pipeline;
    this.group = bindGroup(device, this.pipeline, [uniforms, this.segments]);
  }

  upload(orders: OrderLines): void {
    this.count = orders.count;
    if (this.count > 0)
      this.device.queue.writeBuffer(this.segments, 0, orders.data, 0, this.count * SEGMENT_FLOATS);
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.count === 0) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(6, this.count);
  }
}
