// A texture read back to the CPU: copied into a mappable buffer in the
// frame's own encoder, then mapped. read() rejects if mapping fails.
import type { PixelImage } from "../../../scene/dist/index.js";

interface Readback {
  read(): Promise<PixelImage>;
}

export function copyOut(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  texture: GPUTexture,
): Readback {
  const bytesPerRow = Math.ceil((texture.width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * texture.height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [
    texture.width,
    texture.height,
  ]);
  return {
    async read(): Promise<PixelImage> {
      try {
        await buffer.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(buffer.getMappedRange()).slice();
        const { width, height, format } = texture;
        return { bytes, width, height, bytesPerRow, bgra: format.startsWith("bgra") };
      } finally {
        buffer.destroy();
      }
    },
  };
}
