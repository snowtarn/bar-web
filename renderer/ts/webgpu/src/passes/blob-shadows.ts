// Blob shadows: a soft dark disc on the ground under each mobile unit drawn as
// its model, where the sun would cast its shadow (shaders/blob-shadow.wgsl). One
// disc per model instance, written each frame. Buildings get none: they stand
// flat on their footprint, and their large discs overlapping in a base are costly.

import { BLOB_FLOATS } from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { BLOB_SHADOW_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

// Darkens what is under it (alpha blending of black).
const DARKEN: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

/** Depth tested against the ground, not written. */
export function blobShadowPass(
  device: GPUDevice,
  target: RenderTarget,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
): InstancedPass {
  return new InstancedPass(device, target, {
    code: BLOB_SHADOW_SHADER,
    blend: DARKEN,
    depthCompare: "less-equal",
    floats: BLOB_FLOATS,
    vertices: 6,
    resources: (blobs) => [buffers.uniforms, buffers.heights, blobs],
  });
}
