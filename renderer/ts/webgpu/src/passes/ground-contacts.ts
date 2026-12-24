// The dirty soil at the walls of buildings (shaders/ground-contact.wgsl): the scene's plates
// (overlays/unit-contacts.ts) as instances, drawn for their depth, then as factors of the ground's
// colour where theirs is the depth, so that the soil of neighbours does not add up.
import { type Discs, PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { GROUND_CONTACT_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";
import type { RenderPipelines } from "./pipelines.ts";

/** Twice the product of the pass's colour and the ground's: 0.5 leaves the ground as it is. */
export const SCALED: GPUBlendState = {
  color: { srcFactor: "dst", dstFactor: "src" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};
const UNCHANGED: GPUBlendState = {
  color: { srcFactor: "zero", dstFactor: "one" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

export const GROUND_CONTACT_PIPELINES = {
  contactDepths: {
    code: GROUND_CONTACT_SHADER,
    blend: UNCHANGED,
    depthCompare: "less",
    depthWrite: true,
  },
  groundContacts: { code: GROUND_CONTACT_SHADER, blend: SCALED, depthCompare: "equal" },
} satisfies Record<string, PipelineSpec>;

export class GroundContactGpu {
  private readonly device: GPUDevice;
  private readonly pipelines: GPURenderPipeline[];
  private readonly buffers: { uniforms: GPUBuffer; heights: GPUBuffer };
  private passes: InstancedPass[] = [];

  constructor(
    device: GPUDevice,
    { contactDepths, groundContacts }: RenderPipelines,
    buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
  ) {
    this.device = device;
    this.pipelines = [contactDepths, groundContacts];
    this.buffers = buffers;
  }

  get bytes(): number {
    return this.passes.reduce((sum, pass) => sum + pass.bytes, 0);
  }

  /** Takes the ground's colours from the map's picture from now on. */
  bind(picture: GPUTextureView, sampler: GPUSampler): void {
    const { uniforms, heights } = this.buffers;
    this.passes = this.pipelines.map(
      (pipeline) =>
        new InstancedPass(this.device, pipeline, {
          floats: PLATE_FLOATS,
          vertices: PLATE_CELLS ** 2 * 6,
          resources: (contacts) => [uniforms, heights, contacts, picture, sampler],
        }),
    );
  }

  upload(contacts: Discs): void {
    for (const pass of this.passes) pass.upload(contacts.data, contacts.count);
  }

  draw(pass: GPURenderPassEncoder): void {
    for (const each of this.passes) each.draw(pass);
  }
}
