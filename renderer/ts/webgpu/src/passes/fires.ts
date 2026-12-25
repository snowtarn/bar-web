// The fires' pass (shaders/fire.wgsl) over the rings of particles the
// scene's fires.ts lays: each update writes the runs that changed.
// Premultiplied over what is behind, depth tested, not written.
import { FIRE_CAPACITY, FIRE_FLOATS, type Fires } from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";
import { FIRE_SHADER } from "../shaders/wgsl.ts";
import { LaterGroup } from "./later-group.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const FIRE_PIPELINE: PipelineSpec = {
  code: FIRE_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export class FireGpu {
  private readonly device: GPUDevice;
  private readonly particles: GPUBuffer;
  private readonly group: LaterGroup;
  private drawn = 0;
  private reads = 0;

  constructor(
    device: GPUDevice,
    pipeline: () => GPURenderPipeline | null,
    uniforms: GPUBuffer,
    viewGrid: GPUBuffer,
  ) {
    this.device = device;
    this.particles = gpuBuffer(device, FIRE_CAPACITY * FIRE_FLOATS * 4, GPUBufferUsage.STORAGE);
    this.group = new LaterGroup(device, pipeline, () => [uniforms, this.particles, viewGrid]);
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
    if (this.drawn > 0 && this.group.set(pass)) pass.draw(6, this.drawn);
  }
}
