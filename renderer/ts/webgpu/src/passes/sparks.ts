// The pass of the sparks where beams and EMP weapons hit (shaders/sparks.wgsl) over the bursts the
// scene's sparks.ts writes each frame: added to what is behind, depth tested, not written.
import { SPARK_FLOATS, SPARK_PIECES, SPARK_STREAKS } from "../../../scene/dist/index.js";
import { SPARKS_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const SPARK_PIPELINE: PipelineSpec = {
  code: SPARKS_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function sparkPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: SPARK_FLOATS,
    vertices: SPARK_STREAKS * SPARK_PIECES * 6,
    resources: (bursts) => [uniforms, bursts],
  });
}
