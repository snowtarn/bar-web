// The buffers frames are packed into (frame-packet.ts), reused: the page gives
// each back once it wrote the frame into its block, so that decoding makes no
// garbage in either thread. Bounded: beyond MAX_POOLED_BYTES (8 MB) the smaller
// buffers are dropped for larger ones (a seek's packet is the costliest to make
// again). Buffers are made in powers of two, so that a frame of another size
// than the last still finds one that fits.
export const MAX_POOLED_BYTES = 8 << 20;
const MIN_BUFFER = 1 << 14;

const classOf = (bytes: number) => Math.max(MIN_BUFFER, 2 ** Math.ceil(Math.log2(bytes)));

export class FramePool {
  private free: ArrayBuffer[] = [];
  private freeBytes = 0;
  made = 0; // buffers made (for tests and statistics)

  // A buffer of at least `bytes` (the smallest free one that fits, or a new one).
  take(bytes: number): ArrayBuffer {
    let best = -1;
    this.free.forEach((b, i) => {
      if (
        b.byteLength >= bytes &&
        (best < 0 || b.byteLength < (this.free[best] as ArrayBuffer).byteLength)
      )
        best = i;
    });
    if (best < 0) {
      this.made++;
      return new ArrayBuffer(classOf(bytes));
    }
    const buffer = this.free[best] as ArrayBuffer;
    this.free.splice(best, 1);
    this.freeBytes -= buffer.byteLength;
    return buffer;
  }

  give(buffer: ArrayBuffer): void {
    const n = buffer.byteLength;
    if (n === 0 || n > MAX_POOLED_BYTES) return;
    while (this.freeBytes + n > MAX_POOLED_BYTES && this.dropSmallerThan(n));
    if (this.freeBytes + n > MAX_POOLED_BYTES) return;
    this.free.push(buffer);
    this.freeBytes += n;
  }

  // Drops the smallest free buffer if it is smaller than `bytes`.
  private dropSmallerThan(bytes: number): boolean {
    let smallest = -1;
    this.free.forEach((b, i) => {
      if (smallest < 0 || b.byteLength < (this.free[smallest] as ArrayBuffer).byteLength)
        smallest = i;
    });
    const buffer = this.free[smallest];
    if (!buffer || buffer.byteLength >= bytes) return false;
    this.free.splice(smallest, 1);
    this.freeBytes -= buffer.byteLength;
    return true;
  }

  get pooledBytes(): number {
    return this.freeBytes;
  }
}
