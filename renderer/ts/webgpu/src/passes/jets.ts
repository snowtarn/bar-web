// The jet flames' pass (shaders/jet.wgsl) over the flames the scene's jets.ts writes each frame:
// added to what is behind, depth tested, not written.
import { JET_FLOATS } from "../../../scene/dist/index.js";
import { JET_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const JET_PIPELINE: PipelineSpec = {
  code: JET_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function jetPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: JET_FLOATS,
    vertices: 6,
    resources: (jets) => [uniforms, jets],
  });
}
