// Snow (shaders/snow.wgsl) over the layers of the scene's snow.ts: additive, depth tested, not written.
import { SNOW_FLAKES, SNOW_FLOATS } from "../../../scene/dist/index.js";
import { SNOW_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const SNOW_PIPELINE: PipelineSpec = {
  code: SNOW_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function snowPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: SNOW_FLOATS,
    vertices: SNOW_FLAKES * 6,
    resources: (layers) => [uniforms, layers],
  });
}
