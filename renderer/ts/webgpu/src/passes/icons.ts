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
  type UnitBatches,
} from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { linearSampler } from "../backend/textures.ts";
import { ICON_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { ALPHA_BLEND } from "./pipeline.ts";

export class IconGpu {
  private readonly device: GPUDevice;
  private readonly atlas: GPUTexture;
  private readonly pass: InstancedPass;

  constructor(device: GPUDevice, target: RenderTarget, uniforms: GPUBuffer, teams: GPUBuffer) {
    this.device = device;
    const atlas = device.createTexture({
      size: [ATLAS_SIZE, ATLAS_SIZE],
      mipLevelCount: ATLAS_LEVELS,
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const sampler = linearSampler(device);
    this.atlas = atlas;
    // Blended over everything.
    this.pass = new InstancedPass(device, target, {
      code: ICON_SHADER,
      blend: ALPHA_BLEND,
      depthCompare: "always",
      floats: ICON_FLOATS,
      vertices: 6,
      resources: (icons) => [uniforms, icons, teams, atlas.createView(), sampler],
    });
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
    return this.pass.bytes;
  }

  upload(batches: UnitBatches): void {
    this.pass.upload(batches.icons, batches.iconCount);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass.draw(pass);
  }
}
