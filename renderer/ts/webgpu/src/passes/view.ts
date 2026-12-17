// The view's line-of-sight grid on the GPU: its cells packed four to a
// u32 in a storage buffer, which the terrain (fog of war) and the shots (not
// drawn out of sight) read. Uploaded when a new grid was copied.
import type { ViewCopy } from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";

export class ViewGpu {
  readonly buffer: GPUBuffer;
  private readonly device: GPUDevice;
  private readonly packed: Uint8Array;
  private uploadedCopies = -1;

  constructor(device: GPUDevice, cells: number) {
    this.device = device;
    this.packed = new Uint8Array(Math.max(16, Math.ceil(cells / 4) * 4));
    this.buffer = gpuBuffer(device, this.packed.byteLength, GPUBufferUsage.STORAGE);
  }

  /** Uploads the copy's grid if it is a newer one than on the GPU. */
  upload(view: ViewCopy): void {
    if (view.gridCopies === this.uploadedCopies) return;
    this.uploadedCopies = view.gridCopies;
    this.packed.set(view.grid);
    this.device.queue.writeBuffer(this.buffer, 0, this.packed);
  }
}
