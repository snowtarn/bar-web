// Range rings on the GPU (shaders/range-ring.wgsl): a thin ring per range ring the
// page asked for, written each frame (range-rings.ts).
import { RANGE_RING, RANGE_RING_FLOATS } from "../../../scene/dist/index.js";
import { RANGE_RING_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { ALPHA_BLEND, type PipelineSpec } from "./pipeline.ts";

export const RANGE_RING_PIPELINE: PipelineSpec = {
  code: RANGE_RING_SHADER,
  blend: ALPHA_BLEND,
  depthCompare: "less-equal",
};

export function rangeRingsPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: RANGE_RING_FLOATS,
    vertices: RANGE_RING.segments * 6,
    resources: (rings) => [buffers.uniforms, buffers.heights, rings],
  });
}
