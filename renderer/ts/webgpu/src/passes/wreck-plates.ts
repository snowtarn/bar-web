// The dark ground under wrecks (shaders/ground-blob.wgsl): the scene's plates (overlays/
// wreck-plates.ts) as instances, blended over the ground as the buildings' plates are.
import { PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { GROUND_BLOB_SHADER } from "../shaders/wgsl.ts";
import { GROUND_PLATE_PIPELINE } from "./ground-plates.ts";
import { InstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

export const WRECK_PLATE_PIPELINE: PipelineSpec = {
  ...GROUND_PLATE_PIPELINE,
  code: GROUND_BLOB_SHADER,
};

export function wreckPlatePass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  { uniforms, heights }: { uniforms: GPUBuffer; heights: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: PLATE_FLOATS,
    vertices: PLATE_CELLS ** 2 * 6,
    resources: (blobs) => [uniforms, heights, blobs],
  });
}
