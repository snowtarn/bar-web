// A texture's levels (texture-data.ts) uploaded to WebGPU.
import { copyExtent, type TextureData, textureSize } from "../../../scene/dist/index.js";

export function uploadTexture(device: GPUDevice, texture: TextureData): GPUTexture {
  const gpu = device.createTexture({
    size: textureSize(texture),
    format: texture.format,
    mipLevelCount: texture.levels.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  texture.levels.forEach((level, mip) => {
    const layout = { bytesPerRow: level.bytesPerRow, rowsPerImage: level.rowsPerImage };
    device.queue.writeTexture(
      { texture: gpu, mipLevel: mip },
      level.data,
      layout,
      copyExtent(texture.format, level),
    );
  });
  return gpu;
}

/** A trilinear sampler, clamped at the edges or repeated, with up to `maxAnisotropy` samples. */
export function linearSampler(
  device: GPUDevice,
  address: GPUAddressMode = "clamp-to-edge",
  maxAnisotropy = 1,
): GPUSampler {
  return device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    mipmapFilter: "linear",
    addressModeU: address,
    addressModeV: address,
    maxAnisotropy,
  });
}
