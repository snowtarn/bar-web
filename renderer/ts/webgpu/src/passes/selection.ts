// Selection markers on the GPU (shaders/selection.wgsl): one ring per
// selected unit, written each frame from where the units are drawn.
import { RING, RING_FLOATS } from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { SELECTION_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { ALPHA_BLEND } from "./pipeline.ts";

export function selectionPass(
  device: GPUDevice,
  target: RenderTarget,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer; teams: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, target, {
    code: SELECTION_SHADER,
    blend: ALPHA_BLEND,
    depthCompare: "less-equal",
    floats: RING_FLOATS,
    vertices: RING.segments * 6,
    resources: (rings) => [buffers.uniforms, buffers.heights, rings, buffers.teams],
  });
}
