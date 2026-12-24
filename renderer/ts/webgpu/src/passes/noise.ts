// The noise that units differ by (scene's noise-volume.ts) as a texture, read by the models' shader
// (shaders/include/unit-variety.wgsl).
import { NOISE_SIDE, noiseVolume } from "../../../scene/dist/index.js";

export interface Noise {
  view: GPUTextureView;
  sampler: GPUSampler;
}

export function noiseTexture(device: GPUDevice): Noise {
  const size = [NOISE_SIDE, NOISE_SIDE, NOISE_SIDE];
  const texture = device.createTexture({
    size,
    dimension: "3d",
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const rows = { bytesPerRow: NOISE_SIDE * 4, rowsPerImage: NOISE_SIDE };
  device.queue.writeTexture({ texture }, noiseVolume(), rows, size);
  return { view: texture.createView(), sampler: smoothSampler(device) };
}

function smoothSampler(device: GPUDevice): GPUSampler {
  return device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "repeat",
    addressModeW: "repeat",
  });
}
