// The fires' pass (shaders/fire.wgsl) over the rings of particles the
// scene's fires.ts lays: each update writes the runs that changed.
// Premultiplied over what is behind, depth tested, not written.
import { FIRE_CAPACITY, FIRE_FLOATS, type Fires } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import { FIRE_SHADER } from "../shaders/wgsl.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const FIRE_PIPELINE: PipelineSpec = {
  code: FIRE_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export class FireGpu {
  private readonly device: GPUDevice;
  private readonly particles: GPUBuffer;
  private readonly pipeline: GPURenderPipeline;
  private readonly group: GPUBindGroup;
  private drawn = 0;
  private reads = 0;

  constructor(
    device: GPUDevice,
    pipeline: GPURenderPipeline,
    uniforms: GPUBuffer,
    viewGrid: GPUBuffer,
  ) {
    this.device = device;
    this.particles = gpuBuffer(device, FIRE_CAPACITY * FIRE_FLOATS * 4, GPUBufferUsage.STORAGE);
    this.pipeline = pipeline;
    this.group = bindGroup(device, this.pipeline, [uniforms, this.particles, viewGrid]);
  }

  upload(fires: Fires): void {
    this.drawn = fires.drawn;
    if (fires.reads === this.reads) return;
    this.reads = fires.reads;
    for (let r = 0; r < fires.runCount; r++) {
      const at = (fires.runs[r * 2] as number) * FIRE_FLOATS;
      const length = (fires.runs[r * 2 + 1] as number) * FIRE_FLOATS;
      this.device.queue.writeBuffer(this.particles, at * 4, fires.data, at, length);
    }
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.drawn === 0) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(6, this.drawn);
  }
}
