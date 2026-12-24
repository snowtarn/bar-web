// The ground where units and buildings stand (shaders/ground-contact.wgsl): the scene's blobs
// (overlays/unit-contacts.ts) as instances, each a factor of the ground's colour.
import { PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { GROUND_CONTACT_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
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

export function groundContactPass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  { uniforms, heights }: { uniforms: GPUBuffer; heights: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: PLATE_FLOATS,
    vertices: PLATE_CELLS ** 2 * 6,
    resources: (contacts) => [uniforms, heights, contacts],
  });
}
