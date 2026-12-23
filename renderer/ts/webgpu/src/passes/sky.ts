// The sky below the horizon (sky.wgsl): drawn after the opaque ground, only on a
// map that sets a water plane colour.
import { bindGroup } from "../backend/bind-groups.ts";
import { SKY_SHADER } from "../shaders/wgsl.ts";
import type { PipelineSpec } from "./pipeline.ts";

const CUBE_VERTICES = 36;

export const SKY_PIPELINE: PipelineSpec = { code: SKY_SHADER, depthCompare: "less-equal" };

export class SkyGpu {
  private readonly pipeline: GPURenderPipeline;
  private readonly group: GPUBindGroup;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, uniforms: GPUBuffer) {
    this.pipeline = pipeline;
    this.group = bindGroup(device, this.pipeline, [uniforms]);
  }

  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(CUBE_VERTICES);
  }
}
