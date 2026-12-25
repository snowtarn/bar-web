// The dirty soil at the walls of buildings (shaders/ground-contact.wgsl): the scene's contacts
// (overlays/unit-contacts.ts) as instances, each a factor of the ground's colour.
import { CONTACT_FLOATS, type Discs, PLATE_CELLS } from "../../../scene/dist/index.js";
import { GROUND_CONTACT_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

/** Twice the product of the pass's colour and the ground's: 0.5 leaves the ground as it is. */
export const SCALED: GPUBlendState = {
  color: { srcFactor: "dst", dstFactor: "src" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

export const GROUND_CONTACT_PIPELINE: PipelineSpec = {
  code: GROUND_CONTACT_SHADER,
  blend: SCALED,
  depthCompare: "less-equal",
};

export class GroundContactGpu {
  private readonly device: GPUDevice;
  private readonly pipeline: () => GPURenderPipeline | null;
  private readonly buffers: { uniforms: GPUBuffer; heights: GPUBuffer };
  private pass: LaterInstancedPass | null = null;

  constructor(
    device: GPUDevice,
    pipeline: () => GPURenderPipeline | null,
    buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
  ) {
    this.device = device;
    this.pipeline = pipeline;
    this.buffers = buffers;
  }

  get bytes(): number {
    return this.pass?.bytes ?? 0;
  }

  /** Takes the ground's colours from the map's picture from now on. */
  bind(picture: GPUTextureView, sampler: GPUSampler): void {
    const { uniforms, heights } = this.buffers;
    this.pass = new LaterInstancedPass(this.device, this.pipeline, {
      floats: CONTACT_FLOATS,
      vertices: PLATE_CELLS ** 2 * 6,
      resources: (contacts) => [uniforms, heights, contacts, picture, sampler],
    });
  }

  upload({ data, count }: Discs): void {
    this.pass?.upload(data, count);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass?.draw(pass);
  }
}
