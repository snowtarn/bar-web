// Scorch marks (shaders/crater.wgsl): BAR's decal atlas, once the page has
// read it, and the frame's craters (scene effects/craters.ts) as instances,
// uploaded when they changed. The blend keeps the glow plus the ground scaled
// by the shader's alpha (see crater.wgsl).

import { CRATER_FLOATS, type Craters, type TextureData } from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { linearSampler, uploadTexture } from "../backend/textures.ts";
import { CRATER_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

/** Vertices of a crater: GRID × GRID cells of two triangles (crater.wgsl). */
const VERTICES = 8 * 8 * 6;

// glow + ground × alpha; the target's alpha kept.
const SCALE_GROUND: GPUBlendState = {
  color: { srcFactor: "one", dstFactor: "src-alpha" },
  alpha: { srcFactor: "zero", dstFactor: "one" },
};

export class CraterGpu {
  private readonly device: GPUDevice;
  private readonly target: RenderTarget;
  private readonly buffers: { uniforms: GPUBuffer; heights: GPUBuffer };
  private atlas: GPUTexture[] = [];
  private pass: InstancedPass | null = null;
  private builds = -1;

  constructor(
    device: GPUDevice,
    target: RenderTarget,
    buffers: { uniforms: GPUBuffer; heights: GPUBuffer },
  ) {
    this.device = device;
    this.target = target;
    this.buffers = buffers;
  }

  get bytes(): number {
    return this.pass?.bytes ?? 0;
  }

  /** Draws the craters with these atlases (colour, normals) from now on. */
  setAtlas(colour: TextureData, normals: TextureData): void {
    for (const texture of this.atlas) texture.destroy();
    const atlas = [uploadTexture(this.device, colour), uploadTexture(this.device, normals)];
    const sampler = linearSampler(this.device);
    const { uniforms, heights } = this.buffers;
    this.atlas = atlas;
    // Depth tested against the ground, not written.
    this.pass = new InstancedPass(this.device, this.target, {
      code: CRATER_SHADER,
      blend: SCALE_GROUND,
      depthCompare: "less-equal",
      floats: CRATER_FLOATS,
      vertices: VERTICES,
      resources: (craters) => [
        uniforms,
        heights,
        craters,
        ...atlas.map((t) => t.createView()),
        sampler,
      ],
    });
    this.builds = -1;
  }

  upload(craters: Craters): void {
    if (!this.pass || craters.builds === this.builds) return;
    this.builds = craters.builds;
    this.pass.upload(craters.data, craters.count);
  }

  draw(pass: GPURenderPassEncoder): void {
    this.pass?.draw(pass);
  }
}
