// Shadow shapes: the shadow of each unit drawn as its model, where no shadow map is drawn
// (scene's shadow-shapes.ts, shaders/shadow-shape.wgsl).

import { SHADOW_SHAPE_CELLS, SHADOW_SHAPE_FLOATS } from "../../../scene/dist/index.js";
import { SHADOW_SHAPE_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";

/** Blended over what is under it, the target's alpha kept. */
export const DARKEN: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

/** Depth tested against the ground, not written. */
export const SHADOW_SHAPE_PIPELINE: PipelineSpec = {
  code: SHADOW_SHAPE_SHADER,
  blend: DARKEN,
  depthCompare: "less-equal",
};

export function shadowShapePass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: SHADOW_SHAPE_FLOATS,
    vertices: SHADOW_SHAPE_CELLS ** 2 * 6,
    resources: (shapes) => [buffers.uniforms, buffers.heights, shapes],
  });
}
