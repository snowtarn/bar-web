// The map beyond its edges (edge.wgsl, scene's map-edge.ts): eight mirrored
// copies around the map and the seam between them and it, the parts in view, after the terrain.
import type { EdgeView } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { EDGE_SHADER } from "../shaders/wgsl.ts";
import type { PipelineSpec } from "./pipeline.ts";

export const EDGE_PIPELINE: PipelineSpec = {
  code: EDGE_SHADER,
  depthCompare: "less",
  depthWrite: true,
};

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

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, inputs: EdgeInputs) {
    this.device = device;
    this.inputs = inputs;
    this.pipeline = pipeline;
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

  draw(pass: GPURenderPassEncoder, view: EdgeView): void {
    if (!this.group || view.count === 0) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    for (let i = 0; i < view.count; i++) pass.draw(view.vertices[i] as number, 1, view.first[i]);
  }
}
