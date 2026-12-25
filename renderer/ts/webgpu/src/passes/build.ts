// The nano streams' pass (shaders/build.wgsl) over the stream buffer
// build-streams.ts writes: STREAM_PARTICLES instances per stream, glowing
// (added to what is behind), depth tested, not written.
import { STREAM_FLOATS, STREAM_PARTICLES } from "../../../scene/dist/index.js";
import { BUILD_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const BUILD_PIPELINE: PipelineSpec = {
  code: BUILD_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function buildPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
  teams: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: STREAM_FLOATS,
    vertices: 6,
    instancesPer: STREAM_PARTICLES,
    resources: (streams) => [uniforms, null, streams, teams],
  });
}
