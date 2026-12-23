// The large explosions' and launch clouds' side of the GPU (clouds.ts writes
// the particles each frame, shaders/cloud.wgsl draws them): the
// particles on the ground, following the terrain, then those facing the
// camera or flat at their height; premultiplied over what is behind, depth
// tested, not written.

import {
  type CloudInstances,
  GROUND_CAPACITY,
  type GroundParticles,
  PARTICLE_CAPACITY,
  PARTICLE_FLOATS,
} from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import { CLOUD_SHADER } from "../shaders/wgsl.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

const PARTICLES: PipelineSpec = {
  code: CLOUD_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export const CLOUD_PIPELINES = {
  clouds: PARTICLES,
  cloudsOnGround: { ...PARTICLES, vertexEntry: "vsGround" },
} satisfies Record<string, PipelineSpec>;

// The particles on the ground of one size (clouds.ts GroundParticles).
class GroundGpu {
  private readonly device: GPUDevice;
  private readonly particles: GPUBuffer;
  private readonly pipeline: GPURenderPipeline;
  private readonly uniforms: GPUBuffer;
  private readonly heights: GPUBuffer;
  private group: GPUBindGroup | null = null;
  private vertices = 0;
  private count = 0;

  constructor(
    device: GPUDevice,
    pipeline: GPURenderPipeline,
    uniforms: GPUBuffer,
    heights: GPUBuffer,
  ) {
    const bytes = GROUND_CAPACITY * PARTICLE_FLOATS * 4;
    this.device = device;
    this.particles = gpuBuffer(device, bytes, GPUBufferUsage.STORAGE);
    this.pipeline = pipeline;
    this.uniforms = uniforms;
    this.heights = heights;
  }

  bind(map: GPUTextureView, sampler: GPUSampler): void {
    const { device, pipeline, uniforms, heights, particles } = this;
    this.group = bindGroup(device, pipeline, [uniforms, heights, particles, map, sampler]);
  }

  get bytes(): number {
    return this.particles.size;
  }

  upload({ data, count, cells }: GroundParticles): void {
    this.count = count;
    this.vertices = 6 * cells * cells;
    const floats = count * PARTICLE_FLOATS;
    if (count > 0) this.device.queue.writeBuffer(this.particles, 0, data, 0, floats);
  }

  draw(pass: GPURenderPassEncoder): void {
    if (this.count === 0 || !this.group) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.draw(this.vertices, this.count);
  }
}

export class CloudGpu {
  private readonly device: GPUDevice;
  private readonly particles: GPUBuffer;
  private readonly ground: GroundGpu;
  private readonly smallGround: GroundGpu;
  private readonly pipeline: GPURenderPipeline;
  private readonly uniforms: GPUBuffer;
  private readonly heights: GPUBuffer;
  private group: GPUBindGroup | null = null;
  private count = 0;
  private builds = 0;

  constructor(
    device: GPUDevice,
    pipelines: Record<keyof typeof CLOUD_PIPELINES, GPURenderPipeline>,
    uniforms: GPUBuffer,
    heights: GPUBuffer,
  ) {
    this.device = device;
    const storage = GPUBufferUsage.STORAGE;
    this.particles = gpuBuffer(device, PARTICLE_CAPACITY * PARTICLE_FLOATS * 4, storage);
    this.ground = new GroundGpu(device, pipelines.cloudsOnGround, uniforms, heights);
    this.smallGround = new GroundGpu(device, pipelines.cloudsOnGround, uniforms, heights);
    this.pipeline = pipelines.clouds;
    this.uniforms = uniforms;
    this.heights = heights;
  }

  /** The map's picture, whose colour the dust has. */
  bind(map: GPUTextureView, sampler: GPUSampler): void {
    const { device, pipeline, uniforms, heights, particles } = this;
    this.group = bindGroup(device, pipeline, [uniforms, heights, particles, map, sampler]);
    this.ground.bind(map, sampler);
    this.smallGround.bind(map, sampler);
  }

  get bytes(): number {
    return this.particles.size + this.ground.bytes + this.smallGround.bytes;
  }

  upload(clouds: CloudInstances): void {
    if (clouds.builds === this.builds) return;
    this.builds = clouds.builds;
    this.count = clouds.count;
    const floats = this.count * PARTICLE_FLOATS;
    if (floats > 0) this.device.queue.writeBuffer(this.particles, 0, clouds.data, 0, floats);
    this.ground.upload(clouds.ground);
    this.smallGround.upload(clouds.smallGround);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.ground.draw(pass);
    this.smallGround.draw(pass);
    if (this.count > 0 && this.group) {
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, this.group);
      pass.draw(6, this.count);
    }
  }
}
