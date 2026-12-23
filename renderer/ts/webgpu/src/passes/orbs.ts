// The orbs' pass (shaders/orb.wgsl) over the orbs the scene's orbs.ts writes each frame: over what is
// behind by their brightness, depth tested, not written.
import { ORB_FLOATS, ORB_RINGS, ORB_SIDES } from "../../../scene/dist/index.js";
import { ORB_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const ORB_PIPELINE: PipelineSpec = {
  code: ORB_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function orbPass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  uniforms: GPUBuffer,
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: ORB_FLOATS,
    vertices: ORB_RINGS * ORB_SIDES * 6,
    resources: (orbs) => [uniforms, orbs],
  });
}
