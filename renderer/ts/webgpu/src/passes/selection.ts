// Selection markers on the GPU (shaders/selection.wgsl): one ring per
// selected unit, written each frame from where the units are drawn.
import { RING, RING_FLOATS } from "../../../scene/dist/index.js";
import { SELECTION_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { ALPHA_BLEND, type PipelineSpec } from "./pipeline.ts";

export const SELECTION_PIPELINE: PipelineSpec = {
  code: SELECTION_SHADER,
  blend: ALPHA_BLEND,
  depthCompare: "less-equal",
};

export function selectionPass(
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer; teams: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, pipeline, {
    floats: RING_FLOATS,
    vertices: RING.segments * 6,
    resources: (rings) => [buffers.uniforms, buffers.heights, rings, buffers.teams],
  });
}
