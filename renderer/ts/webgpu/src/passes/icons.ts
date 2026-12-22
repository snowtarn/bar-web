// The icons' side of the GPU: the atlas texture (icon-atlas.ts lays it
// out), the instance buffer (unit-batches.ts writes it) and the pipeline
// (shaders/icon.wgsl), blended over everything.

import {
  ATLAS_LEVELS,
  ATLAS_SIZE,
  CELL,
  cellLevels,
  cellOrigin,
  ICON_FLOATS,
  type OrderPictures,
  type UnitBatches,
  type UnitMarks,
} from "../../../scene/dist/index.js";
import { linearSampler } from "../backend/textures.ts";
import { ICON_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass, type InstancedPassSpec } from "./instanced-pass.ts";
import { ALPHA_BLEND, type PipelineSpec } from "./pipeline.ts";

/** Blended over everything. */
export const ICON_PIPELINE: PipelineSpec = {
  code: ICON_SHADER,
  blend: ALPHA_BLEND,
  depthCompare: "always",
};

export class IconGpu {
  private readonly device: GPUDevice;
  private readonly atlas: GPUTexture;
  private readonly pass: InstancedPass;
  private readonly marks: InstancedPass; // the small pictures over units (unit-marks.ts)
  private readonly pictures: InstancedPass; // the orders' (order-pictures.ts)

  constructor(
    device: GPUDevice,
    pipeline: GPURenderPipeline,
    uniforms: GPUBuffer,
    teams: GPUBuffer,
  ) {
    this.device = device;
    const atlas = device.createTexture({
      size: [ATLAS_SIZE, ATLAS_SIZE],
      mipLevelCount: ATLAS_LEVELS,
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const sampler = linearSampler(device);
    this.atlas = atlas;
    const spec: InstancedPassSpec = {
      floats: ICON_FLOATS,
      vertices: 6,
      resources: (icons) => [uniforms, icons, teams, atlas.createView(), sampler],
    };
    this.pass = new InstancedPass(device, pipeline, spec);
    this.marks = new InstancedPass(device, pipeline, spec);
    this.pictures = new InstancedPass(device, pipeline, spec);
  }

  /** Writes one icon's pixels (CELL × CELL RGBA8) into its cell of the atlas, every mip level. */
  setCell(cell: number, pixels: Uint8Array): void {
    const [x, y] = cellOrigin(cell);
    cellLevels(pixels).forEach((level, mipLevel) => {
      const side = CELL >> mipLevel;
      this.device.queue.writeTexture(
        { texture: this.atlas, mipLevel, origin: [x >> mipLevel, y >> mipLevel] },
        level,
        { bytesPerRow: side * 4 },
        [side, side],
      );
    });
  }

  get bytes(): number {
    return this.pass.bytes + this.marks.bytes + this.pictures.bytes;
  }

  upload(batches: UnitBatches, marks: UnitMarks, pictures: OrderPictures): void {
    this.pass.upload(batches.icons, batches.iconCount);
    this.marks.upload(marks.data, marks.count);
    this.pictures.upload(pictures.data, pictures.count);
  }

  drawPictures(pass: GPURenderPassEncoder): void {
    this.pictures.draw(pass);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass.draw(pass);
    this.marks.draw(pass);
  }
}
