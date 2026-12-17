// How much of the game's files a frame may bring in. Loading a file
// decompresses and decodes it into arrays that are garbage soon after, and the
// browser frees them only in a major collection, so a seek that brings in many
// new unit types, loaded back to back, piles up tens of MB between two. Each
// drawn frame lets the loader take files for `bytesPerFrame` bytes (as they are
// decompressed): once the allowance is spent the loader waits for the next
// frame, and a file larger than the allowance is a debt that the next frames
// pay off. A quiet frame saves at most one frame's allowance, so what follows a
// quiet spell is not a burst. A page that is not drawn (a hidden tab) gets one
// frame's allowance every FALLBACK_MS, so that loading goes on.

const FALLBACK_MS = 250;

export class LoadBudget {
  readonly bytesPerFrame: number;
  private left: number; // the allowance; negative: a debt
  private waiting: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(bytesPerFrame: number) {
    this.bytesPerFrame = bytesPerFrame;
    this.left = bytesPerFrame;
  }

  /** Resolves when there is allowance left: take the next file then. */
  ready(): Promise<void> {
    if (this.left > 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      this.timer ??= setTimeout(() => this.frame(), FALLBACK_MS);
    });
  }

  /** A file of `bytes` (as it is decompressed) was taken. */
  spend(bytes: number): void {
    this.left -= bytes;
  }

  /** A frame was drawn: its allowance is added. */
  frame(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.left = Math.min(this.bytesPerFrame, this.left + this.bytesPerFrame);
    if (this.left <= 0) {
      if (this.waiting.length > 0) this.timer = setTimeout(() => this.frame(), FALLBACK_MS);
      return;
    }
    const released = this.waiting;
    this.waiting = [];
    for (const resolve of released) resolve();
  }
}
