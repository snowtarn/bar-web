// A storage buffer with room for a number of slots (an instance, a ring, a dot)
// that grows with the frame's arrays (growth.ts): the backend makes room for
// what the frame holds before it writes the frame, so a buffer is replaced
// between frames, never while one is drawn.
import { MIN_SLOTS } from "../../../scene/dist/index.js";

export class SlotBuffer {
  private readonly device: GPUDevice;
  private readonly usage: number;
  private readonly bytesPerSlot: number;
  private slots: number;
  private gpu: GPUBuffer;

  /** usage: how it is used besides being written (STORAGE, ...). */
  constructor(device: GPUDevice, usage: number, bytesPerSlot: number, slots = MIN_SLOTS) {
    this.device = device;
    this.usage = usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.bytesPerSlot = bytesPerSlot;
    this.slots = slots;
    this.gpu = this.create(slots);
  }

  /** The bytes it holds now. */
  get bytes(): number {
    return this.gpu.size;
  }

  /** The buffer as it is now (it is replaced when it grows: bind it again). */
  get buffer(): GPUBuffer {
    return this.gpu;
  }

  /**
   * Makes room for `slots` slots, keeping what is in the buffer. Returns
   * whether the buffer was replaced, so that what binds it can bind it again.
   */
  reserve(slots: number): boolean {
    if (slots <= this.slots) return false;
    const larger = this.create(slots);
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.gpu, 0, larger, 0, this.gpu.size);
    this.device.queue.submit([encoder.finish()]);
    this.gpu.destroy();
    this.gpu = larger;
    this.slots = slots;
    return true;
  }

  /** Writes data[from, floats) where it is in the buffer (from: default the start). */
  write(data: Float32Array, floats: number, from = 0): void {
    if (floats > from) this.device.queue.writeBuffer(this.gpu, from * 4, data, from, floats - from);
  }

  private create(slots: number): GPUBuffer {
    return this.device.createBuffer({ size: slots * this.bytesPerSlot, usage: this.usage });
  }
}
