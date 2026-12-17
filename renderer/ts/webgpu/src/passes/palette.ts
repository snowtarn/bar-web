// The piece palette on the GPU: a storage buffer as large as the store
// (palette-store.ts), written from its changed pages.
import { PALETTE_FLOATS, type PaletteStore } from "../../../scene/dist/index.js";

/** The GPU side: a storage buffer as large as the store, written from it. */
export class PiecePalette {
  readonly store: PaletteStore;
  buffer: GPUBuffer;
  uploaded = 0; // bytes written to the GPU so far
  uploadCalls = 0; // writeBuffer calls so far
  private readonly device: GPUDevice;

  constructor(device: GPUDevice, store: PaletteStore) {
    this.device = device;
    this.store = store;
    this.buffer = this.createBuffer();
  }

  /** Uploads what changed; returns true if the buffer was replaced (bind it again). */
  upload(): boolean {
    const { store } = this;
    const replaced = store.grown;
    if (replaced) {
      this.buffer.destroy();
      this.buffer = this.createBuffer();
      store.grown = false;
      store.touch(0, store.used);
    }
    store.takeDirty((first, count) => {
      this.uploaded += count * PALETTE_FLOATS * 4;
      this.uploadCalls++;
      this.device.queue.writeBuffer(
        this.buffer,
        first * PALETTE_FLOATS * 4,
        store.data,
        first * PALETTE_FLOATS,
        count * PALETTE_FLOATS,
      );
    });
    return replaced;
  }

  get bytes(): number {
    return this.buffer.size;
  }

  private createBuffer(): GPUBuffer {
    return this.device.createBuffer({
      size: this.store.data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }
}
