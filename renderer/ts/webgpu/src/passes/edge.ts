// The map beyond its edges (edge.wgsl, scene's map-edge.ts): eight mirrored
// copies around the map, one instanced draw of a grid each, after the terrain.
import { EDGE_CELLS } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { EDGE_SHADER } from "../shaders/wgsl.ts";
import { renderPipeline } from "./pipeline.ts";

const COPIES = 8;
const VERTICES = EDGE_CELLS * EDGE_CELLS * 6;

/** What the copies read: the frame's uniforms, the heights and their normals. */
interface EdgeInputs {
  uniforms: GPUBuffer;
  heights: GPUBuffer;
  normals: GPUTextureView;
}

export class EdgeGpu {
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly inputs: EdgeInputs;
  private group: GPUBindGroup | null = null;

  constructor(device: GPUDevice, target: RenderTarget, inputs: EdgeInputs) {
    this.device = device;
    this.inputs = inputs;
    this.pipeline = renderPipeline(device, target, {
      code: EDGE_SHADER,
      depthCompare: "less",
      depthWrite: true,
    });
  }

  /** Colours the copies with this map texture (the minimap) from now on. */
  bind(mapTexture: GPUTextureView, sampler: GPUSampler): void {
    const { uniforms, heights, normals } = this.inputs;
    this.group = bindGroup(this.device, this.pipeline, [
      uniforms,
      heights,
      mapTexture,
      sampler,
      normals,
    ]);
  }

  draw(pass: GPURenderPassEncoder): void {
    if (!this.group) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(VERTICES, COPIES);
  }
}
