// What ground is made of (scene's ground-matter.ts) as the layers of one texture, which the terrain reads
// (shaders/include/ground-matter.wgsl). Made when a quality first draws it, one blank texel until then.
import {
  MATTER_SIZE,
  MATTERS,
  matterTexture,
  type TextureData,
} from "../../../scene/dist/index.js";

export class GroundMatterGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private made = false;

  constructor(device: GPUDevice) {
    this.device = device;
    this.view = layered(device, 1, 1).createView({ dimension: "2d-array" });
  }

  /** Makes the layers once `wanted`. */
  want(wanted: boolean): void {
    if (!wanted || this.made) return;
    this.made = true;
    const layers = MATTERS.map((matter) => matterTexture(matter));
    const texture = layered(this.device, MATTER_SIZE, Math.log2(MATTER_SIZE) + 1);
    for (const [layer, data] of layers.entries()) this.write(texture, layer, data);
    this.view = texture.createView({ dimension: "2d-array" });
  }

  private write(texture: GPUTexture, layer: number, { levels }: TextureData): void {
    for (const [mipLevel, { data, bytesPerRow, rowsPerImage, width, height }] of levels.entries())
      this.device.queue.writeTexture(
        { texture, mipLevel, origin: [0, 0, layer] },
        data,
        { bytesPerRow, rowsPerImage },
        [width, height, 1],
      );
  }
}

function layered(device: GPUDevice, side: number, mipLevelCount: number): GPUTexture {
  return device.createTexture({
    size: [side, side, MATTERS.length],
    format: "rgba8unorm",
    mipLevelCount,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
}
