// The render pipeline most passes draw with: one shader module (entry points vs
// and fs), triangle lists, no culling, layout "auto", the target's format, depth
// format and samples. Passes differ in how they blend and test depth.
import type { RenderTarget } from "../backend/render-target.ts";

/** Colour over what is behind it, by its alpha. */
export const ALPHA_BLEND: GPUBlendState = {
  color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
};

/** Premultiplied colour over what is behind it (alpha 0: added to it, a glow). */
export const PREMULTIPLIED_BLEND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
  alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
};

export interface PipelineSpec {
  code: string;
  /** How the colour meets what is behind it (default: it replaces it). */
  blend?: GPUBlendState;
  depthCompare: GPUCompareFunction;
  /** Whether depth is written (default not). */
  depthWrite?: boolean;
  /** The vertex stage's entry point (default "vs"). */
  vertexEntry?: string;
  vertexConstants?: Record<string, number>;
  fragmentConstants?: Record<string, number>;
}

export function renderPipeline(
  device: GPUDevice,
  target: RenderTarget,
  spec: PipelineSpec,
): GPURenderPipeline {
  const module = device.createShaderModule({ code: spec.code });
  return device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: spec.vertexEntry ?? "vs", constants: spec.vertexConstants },
    fragment: {
      module,
      entryPoint: "fs",
      targets: [{ format: target.format, blend: spec.blend }],
      constants: spec.fragmentConstants,
    },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: {
      format: target.depthFormat,
      depthWriteEnabled: spec.depthWrite ?? false,
      depthCompare: spec.depthCompare,
    },
    multisample: { count: target.samples },
  });
}
