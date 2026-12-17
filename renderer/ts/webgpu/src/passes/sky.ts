// The sky below the horizon (sky.wgsl): drawn after the opaque ground, only on a
// map that sets a water plane colour.
import { bindGroup } from "../backend/bind-groups.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { SKY_SHADER } from "../shaders/wgsl.ts";
import { renderPipeline } from "./pipeline.ts";

const CUBE_VERTICES = 36;

export class SkyGpu {
  private readonly pipeline: GPURenderPipeline;
  private readonly group: GPUBindGroup;

  constructor(device: GPUDevice, target: RenderTarget, uniforms: GPUBuffer) {
    this.pipeline = renderPipeline(device, target, {
      code: SKY_SHADER,
      depthCompare: "less-equal",
    });
    this.group = bindGroup(device, this.pipeline, [uniforms]);
  }

  draw(pass: GPURenderPassEncoder): void {
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(CUBE_VERTICES);
  }
}
