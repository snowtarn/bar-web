// The pass of the pieces of metal that fly from units and buildings that die (shaders/shards.wgsl) over those the scene's
// shards.ts writes each frame: opaque.
import { SHARD_FLOATS, SHARD_VERTICES } from "../../../scene/dist/index.js";
import { SHARDS_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

export const SHARD_PIPELINE: PipelineSpec = {
  code: SHARDS_SHADER,
  depthCompare: "less",
  depthWrite: true,
};

export function shardPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: SHARD_FLOATS,
    vertices: SHARD_VERTICES,
    resources: (shards) => [uniforms, shards],
  });
}
