// The laser beams' pass (shaders/beam.wgsl) over the beams the scene's beams.ts
// writes each frame: added to what is behind, depth tested, not written.
import { BEAM_FLOATS } from "../../../scene/dist/index.js";
import { BEAM_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const BEAM_PIPELINE: PipelineSpec = {
  code: BEAM_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function beamPass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  uniforms: GPUBuffer,
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: BEAM_FLOATS,
    vertices: 18,
    resources: (beams) => [uniforms, beams],
  });
}
