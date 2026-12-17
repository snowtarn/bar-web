// The large explosions' and launch clouds' side of the GPU (clouds.ts writes
// the particles each frame, shaders/cloud.wgsl draws them): the
// particles facing the camera or flat at their height, then those on the
// ground, following the terrain; premultiplied over what is behind, depth
// tested, not written.

import {
  type CloudInstances,
  GROUND_CAPACITY,
  GROUND_CELLS,
  PARTICLE_CAPACITY,
  PARTICLE_FLOATS,
} from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import type { RenderTarget } from "../backend/render-target.ts";
import { CLOUD_SHADER } from "../shaders/wgsl.ts";
import { PREMULTIPLIED_BLEND, renderPipeline } from "./pipeline.ts";

export class CloudGpu {
  private readonly device: GPUDevice;
  private readonly particles: GPUBuffer;
  private readonly ground: GPUBuffer;
  private readonly pipeline: GPURenderPipeline;
  private readonly groundPipeline: GPURenderPipeline;
  private readonly group: GPUBindGroup;
  private readonly groundGroup: GPUBindGroup;
  private count = 0;
  private groundCount = 0;
  private builds = 0;

  constructor(device: GPUDevice, target: RenderTarget, uniforms: GPUBuffer, heights: GPUBuffer) {
    this.device = device;
    const storage = GPUBufferUsage.STORAGE;
    this.particles = gpuBuffer(device, PARTICLE_CAPACITY * PARTICLE_FLOATS * 4, storage);
    this.ground = gpuBuffer(device, GROUND_CAPACITY * PARTICLE_FLOATS * 4, storage);
    this.pipeline = cloudPipeline(device, target, "vs");
    this.groundPipeline = cloudPipeline(device, target, "vsGround");
    this.group = bindGroup(device, this.pipeline, [uniforms, null, this.particles]);
    this.groundGroup = bindGroup(device, this.groundPipeline, [uniforms, heights, this.ground]);
  }

  get bytes(): number {
    return this.particles.size + this.ground.size;
  }

  upload(clouds: CloudInstances): void {
    if (clouds.builds === this.builds) return;
    this.builds = clouds.builds;
    this.count = clouds.count;
    this.groundCount = clouds.groundCount;
    const queue = this.device.queue;
    if (this.count > 0)
      queue.writeBuffer(this.particles, 0, clouds.data, 0, this.count * PARTICLE_FLOATS);
    if (this.groundCount > 0)
      queue.writeBuffer(this.ground, 0, clouds.ground, 0, this.groundCount * PARTICLE_FLOATS);
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.groundCount > 0) {
      pass.setPipeline(this.groundPipeline);
      pass.setBindGroup(0, this.groundGroup);
      pass.draw(6 * GROUND_CELLS * GROUND_CELLS, this.groundCount);
    }
    if (this.count > 0) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.group);
      pass.draw(6, this.count);
    }
  }
}

function cloudPipeline(
  device: GPUDevice,
  target: RenderTarget,
  vertexEntry: string,
): GPURenderPipeline {
  return renderPipeline(device, target, {
    code: CLOUD_SHADER,
    blend: PREMULTIPLIED_BLEND,
    depthCompare: "less",
    vertexEntry,
  });
}
