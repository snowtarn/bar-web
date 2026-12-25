// The marks units leave on the ground (shaders/ground-track.wgsl): the scene's plates
// (effects/tracks.ts) as instances, each a factor of the ground's colour.
import { PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { GROUND_TRACK_SHADER } from "../shaders/wgsl.ts";
import { SCALED } from "./ground-contacts.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

export const TRACK_PIPELINE: PipelineSpec = {
  code: GROUND_TRACK_SHADER,
  blend: SCALED,
  depthCompare: "less-equal",
};

export function trackPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  { uniforms, heights }: { uniforms: GPUBuffer; heights: GPUBuffer },
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: PLATE_FLOATS,
    vertices: PLATE_CELLS ** 2 * 6,
    resources: (tracks) => [uniforms, heights, tracks],
  });
}
