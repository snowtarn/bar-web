// The copy of the picture drawn before the water that the water reads what is
// below it from (shaders/water.wgsl, FX_WATER_REFRACTION): the target's size
// and format, made again when the target's size changes.
import type { RenderTarget } from "../backend/render-target.ts";

export class RefractionCopy {
  readonly sampler: GPUSampler;
  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  private copy: GPUTexture;

  constructor(device: GPUDevice, target: RenderTarget) {
    this.device = device;
    this.format = target.format;
    this.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    this.copy = this.made(1, 1);
  }

  get texture(): GPUTexture {
    return this.copy;
  }

  /** The copy for a target `width` × `height`; true if it was made again (rebind it). */
  fit(width: number, height: number): boolean {
    if (this.copy.width === width && this.copy.height === height) return false;
    this.copy.destroy();
    this.copy = this.made(width, height);
    return true;
  }

  private made(width: number, height: number): GPUTexture {
    return this.device.createTexture({
      size: [width, height],
      format: this.format,
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }
}
