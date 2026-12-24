// How a pass describes the render pipeline it draws with, and the WebGPU
// descriptor made of it: one shader module, triangle lists, the target's format,
// depth format and samples. Passes differ in how they blend and test depth.
// pipelines.ts lists every pass's spec; backend/device-pipelines.ts makes them.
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
  /** Draws depth alone, one sample a pixel, into a target of this format (default: the frame's target). */
  depthOnly?: GPUTextureFormat;
  /** Draws into targets of these formats, one sample a pixel, without depth (default: the frame's target). */
  colours?: readonly GPUTextureFormat[];
  /** The stages' entry points (default "vs" and "fs"). */
  vertexEntry?: string;
  fragmentEntry?: string;
  /** No fragment shader: every fragment's depth is written (with `depthOnly`). */
  vertexOnly?: boolean;
  /** Values of the shader's override constants, in both stages. */
  constants?: Record<string, number>;
  /** Vertex buffers read (default none: the vertex shader makes its vertices). */
  vertexBuffers?: GPUVertexBufferLayout[];
  /** Faces left out (default none). */
  cullMode?: GPUCullMode;
  /**
   * The bind groups' layouts, for pipelines that share their groups (default "auto").
   * A function: the visibility constants exist only where WebGPU does.
   */
  groups?: () => readonly GPUBindGroupLayoutDescriptor[];
}

/** Makes a shader's module, or gives the one made of the same code before. */
export type ShaderModules = (code: string) => GPUShaderModule;

export function shaderModules(device: GPUDevice): ShaderModules {
  const made = new Map<string, GPUShaderModule>();
  return (code) => {
    const module = made.get(code) ?? device.createShaderModule({ code });
    made.set(code, module);
    return module;
  };
}

export function pipelineDescriptor(
  device: GPUDevice,
  target: RenderTarget,
  spec: PipelineSpec,
  modules: ShaderModules,
): GPURenderPipelineDescriptor {
  const module = modules(spec.code);
  const { constants, depthOnly } = spec;
  const colours = spec.colours ?? (depthOnly ? [] : [target.format]);
  return {
    layout: pipelineLayout(device, spec),
    vertex: {
      module,
      entryPoint: spec.vertexEntry ?? "vs",
      buffers: spec.vertexBuffers ?? [],
      constants,
    },
    fragment: spec.vertexOnly
      ? undefined
      : {
          module,
          entryPoint: spec.fragmentEntry ?? "fs",
          targets: colours.map((format) => ({ format, blend: spec.blend })),
          constants,
        },
    primitive: { topology: "triangle-list", cullMode: spec.cullMode ?? "none" },
    depthStencil: spec.colours
      ? undefined
      : {
          format: depthOnly ?? target.depthFormat,
          depthWriteEnabled: spec.depthWrite ?? false,
          depthCompare: spec.depthCompare,
        },
    multisample: { count: depthOnly || spec.colours ? 1 : target.samples },
  };
}

function pipelineLayout(device: GPUDevice, { groups }: PipelineSpec): GPUPipelineLayout | "auto" {
  if (!groups) return "auto";
  const bindGroupLayouts = groups().map((group) => device.createBindGroupLayout(group));
  return device.createPipelineLayout({ bindGroupLayouts });
}
