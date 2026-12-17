/** A buffer of `size` bytes (at least 16) for `usage`, written from the CPU. */
export function gpuBuffer(device: GPUDevice, size: number, usage: number): GPUBuffer {
  return device.createBuffer({ size: Math.max(16, size), usage: usage | GPUBufferUsage.COPY_DST });
}
