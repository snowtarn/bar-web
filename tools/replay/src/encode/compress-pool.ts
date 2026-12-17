// Compresses files (chunks) on libuv's threads, `threads` at a time (the bytes do not depend
// on it). A running Brotli holds about 70 MB, whatever the file's size, so only the ones
// running exist: the others wait as bytes. drained() lets a producer wait until at most
// `2 * threads` files are running or waiting, so that nothing piles up when compressing is
// slower than producing.
import { availableParallelism } from "node:os";
import { type Compressor, compressorNamed } from "./compress.ts";

export const DEFAULT_THREADS = Math.min(4, availableParallelism());

export class CompressPool {
  private readonly compressor: Compressor;
  private readonly threads: number;
  private running = 0;
  private pending = 0; // running and waiting
  private readonly queue: (() => void)[] = []; // waiting for a place to run
  private readonly drainWaiters: (() => void)[] = [];

  constructor(compressor: string, threads = DEFAULT_THREADS) {
    this.compressor = compressorNamed(compressor); // fails now for an unknown name
    this.threads = Math.max(1, threads);
  }

  async compress(bytes: Uint8Array): Promise<Uint8Array> {
    this.pending++;
    await this.place();
    try {
      return await this.compressor.compress(bytes);
    } finally {
      this.pending--;
      this.release();
      if (this.pending <= 2 * this.threads) for (const wake of this.drainWaiters.splice(0)) wake();
    }
  }

  // Resolves once at most `2 * threads` files are running or waiting.
  drained(): Promise<void> {
    if (this.pending <= 2 * this.threads) return Promise.resolve();
    return new Promise((resolve) => this.drainWaiters.push(resolve));
  }

  private place(): Promise<void> {
    if (this.running < this.threads) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((go) => this.queue.push(go));
  }

  // Hands the place to the next file waiting, or frees it.
  private release(): void {
    const next = this.queue.shift();
    if (next) next();
    else this.running--;
  }
}
