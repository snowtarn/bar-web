// Ground plates (shaders/ground-plate.wgsl): BAR's atlas, once the page has read it, and the frame's
// plates (scene overlays/ground-plates.ts) as instances.

import {
  BUILDING_PLATE_CELLS,
  type Discs,
  PLATE_FLOATS,
  type TextureData,
} from "../../../scene/dist/index.js";
import { linearSampler, uploadTexture } from "../backend/textures.ts";
import { GROUND_PLATE_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import type { PipelineSpec } from "./pipeline.ts";
import { DARKEN } from "./shadow-shapes.ts";

/** Depth tested against the ground, not written. */
export const GROUND_PLATE_PIPELINE: PipelineSpec = {
  code: GROUND_PLATE_SHADER,
  blend: DARKEN,
  depthCompare: "less-equal",
};

export class GroundPlateGpu {
  private readonly device: GPUDevice;
  private readonly pipeline: () => GPURenderPipeline | null;
  private readonly buffers: { uniforms: GPUBuffer; heights: GPUBuffer };
  private atlas: GPUTexture | null = null;
  private pass: LaterInstancedPass | null = null;

  constructor(
    device: GPUDevice,
    pipeline: () => GPURenderPipeline | null,
    buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
  ) {
    this.device = device;
    this.pipeline = pipeline;
    this.buffers = buffers;
  }

  get bytes(): number {
    return this.pass?.bytes ?? 0;
  }

  /** Draws the plates with this atlas from now on. */
  setAtlas(texture: TextureData): void {
    this.atlas?.destroy();
    const atlas = uploadTexture(this.device, texture);
    const sampler = linearSampler(this.device);
    const { uniforms, heights } = this.buffers;
    this.atlas = atlas;
    this.pass = new LaterInstancedPass(this.device, this.pipeline, {
      floats: PLATE_FLOATS,
      vertices: BUILDING_PLATE_CELLS ** 2 * 6,
      resources: (plates) => [uniforms, heights, plates, atlas.createView(), sampler],
    });
  }

  upload(plates: Discs): void {
    this.pass?.upload(plates.data, plates.count);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass?.draw(pass);
  }
}
