// The ground's large-scale shape (scene's ground-form.ts) as a texture the terrain reads
// (shaders/include/ground-look.wgsl): made once, a look being tried out.
import { groundForm, type Heightmap } from "../../../scene/dist/index.js";

export function groundFormTexture(device: GPUDevice, map: Heightmap): GPUTexture {
  const { width, height, texels } = groundForm(map);
  const texture = device.createTexture({
    size: [width, height],
    format: "rg8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture }, texels, { bytesPerRow: width * 2 }, [width, height]);
  return texture;
}
