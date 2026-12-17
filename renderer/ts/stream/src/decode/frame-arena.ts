// The words a decoded frame is made of (its units, projectile and feature
// slots, events, pieces), taken from one buffer that is reused for the next
// frame instead of a new Uint32Array each: every typed array above 64 bytes has
// a backing store of its own that the collector frees only in a major
// collection, and a frame makes hundreds of them. A frame's arrays are valid
// until the next one is read.
const INITIAL_WORDS = 1 << 15;

export class FrameArena {
  private buffer = new Uint32Array(INITIAL_WORDS);
  private at = 0;

  // Starts a frame: what was taken before may be overwritten.
  reset(): void {
    this.at = 0;
  }

  // `n` zeroed words. A frame that outgrows the buffer moves on to a larger one
  // (the arrays taken so far stay valid in the old).
  take(n: number): Uint32Array {
    if (this.at + n > this.buffer.length) {
      this.buffer = new Uint32Array(Math.max(this.buffer.length * 2, this.at + n));
      this.at = 0;
    }
    const out = this.buffer.subarray(this.at, this.at + n);
    this.at += n;
    return out.fill(0);
  }
}
