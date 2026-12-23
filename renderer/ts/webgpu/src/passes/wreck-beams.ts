// The pass of the columns of light on commanders' wrecks (shaders/wreck-beam.wgsl) over those the
// scene's wreck-beams.ts holds: over what is behind, depth tested, not written.
import { WRECK_BEAM_FLOATS } from "../../../scene/dist/index.js";
import { WRECK_BEAM_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const WRECK_BEAM_PIPELINE: PipelineSpec = {
  code: WRECK_BEAM_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function wreckBeamPass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  uniforms: GPUBuffer,
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: WRECK_BEAM_FLOATS,
    vertices: 6,
    resources: (columns) => [uniforms, columns],
  });
}
