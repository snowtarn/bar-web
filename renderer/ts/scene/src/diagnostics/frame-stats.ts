// Frame times recorded into a fixed buffer during the draw loop (no allocation);
// summarised once at the end.

export interface Summary {
  count: number;
  meanMs: number;
  p50Ms: number;
  p99Ms: number;
  maxMs: number;
}

export class FrameStats {
  private readonly samples: Float64Array;
  private count = 0;

  constructor(capacity: number) {
    this.samples = new Float64Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  add(ms: number): void {
    if (this.count < this.samples.length) this.samples[this.count++] = ms;
  }

  reset(): void {
    this.count = 0;
  }

  summary(): Summary {
    const sorted = this.samples.slice(0, this.count).sort();
    const mean = sorted.reduce((sum, x) => sum + x, 0) / Math.max(1, sorted.length);
    return {
      count: sorted.length,
      meanMs: round(mean),
      p50Ms: round(percentile(sorted, 0.5)),
      p99Ms: round(percentile(sorted, 0.99)),
      maxMs: round(sorted[sorted.length - 1] ?? 0),
    };
  }
}

// Nearest rank on sorted values.
export function percentile(sorted: Float64Array, p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
