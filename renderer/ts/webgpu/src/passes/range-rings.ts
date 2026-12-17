// Range rings on the GPU (shaders/range-ring.wgsl): a thin ring per range ring the
// page asked for, written each frame (range-rings.ts).
import { RANGE_RING, RANGE_RING_FLOATS } from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { RANGE_RING_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { ALPHA_BLEND } from "./pipeline.ts";

export function rangeRingsPass(
  device: GPUDevice,
  target: RenderTarget,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, target, {
    code: RANGE_RING_SHADER,
    blend: ALPHA_BLEND,
    depthCompare: "less-equal",
    floats: RANGE_RING_FLOATS,
    vertices: RANGE_RING.segments * 6,
    resources: (rings) => [buffers.uniforms, buffers.heights, rings],
  });
}
