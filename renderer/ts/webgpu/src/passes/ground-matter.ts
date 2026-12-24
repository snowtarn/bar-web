// What ground is made of (scene's ground-matter.ts) as the layers of one texture, which the terrain reads
// (shaders/include/ground-matter.wgsl). Made when a quality first draws it: each layer takes a tenth of a
// second or more, so they come one at a time between frames, and are flat until then.
import {
  MATTER_SIZE,
  MATTERS,
  matterTexture,
  type TextureData,
} from "../../../scene/dist/index.js";

const FLAT = 128; // no slope, level with its surroundings

export class GroundMatterGpu {
  view: GPUTextureView;
  private readonly device: GPUDevice;
  private made = false;

  constructor(device: GPUDevice) {
    this.device = device;
    this.view = layered(device, 1).createView({ dimension: "2d-array" });
  }

  /** Makes the layers once `wanted`. */
  want(wanted: boolean): void {
    if (!wanted || this.made) return;
    this.made = true;
    const texture = layered(this.device, MATTER_SIZE);
    this.view = texture.createView({ dimension: "2d-array" });
    for (const layer of MATTERS.keys()) this.write(texture, layer, flat());
    void this.fill(texture);
  }

  private async fill(texture: GPUTexture): Promise<void> {
    for (const [layer, matter] of MATTERS.entries()) {
      await new Promise((resolve) => setTimeout(resolve));
      this.write(texture, layer, matterTexture(matter));
    }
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

/** A layer without any relief. */
function flat(): TextureData {
  const levels = [];
  for (let side = MATTER_SIZE; side >= 1; side /= 2) {
    const data = new Uint8Array(side * side * 4).fill(FLAT);
    levels.push({ width: side, height: side, data, bytesPerRow: side * 4, rowsPerImage: side });
  }
  return { format: "rgba8unorm", levels };
}

/** A texture with a layer for each matter, `side` texels a side, with every mip level. */
function layered(device: GPUDevice, side: number): GPUTexture {
  return device.createTexture({
    size: [side, side, MATTERS.length],
    format: "rgba8unorm",
    mipLevelCount: Math.log2(side) + 1,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
}
