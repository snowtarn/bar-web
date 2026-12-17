// How fast the link is, from the requests that finished: each answer of
// at least MIN_SAMPLE_BYTES is a sample of its bytes over the link (as the
// browser's resource timing counts them, compressed) over the time from its first
// byte to its last (so a round trip is not taken for transfer time). Small answers
// only tell the round trip. Answers from the browser's cache are left out. The
// estimate is the lower of a fast and a slow moving average, weighted by each
// sample's duration (conservative: it drops at once and recovers slowly). Requests
// that share the link at once each see a part of it, so the estimate errs low.

export interface Transfer {
  bytes: number; // over the link (0, or `cached`: from the browser's cache)
  start: number; // ms: the request sent
  firstByte: number; // ms: the answer's first byte
  end: number; // ms: its last byte
  cached: boolean;
}

const MIN_SAMPLE_BYTES = 32 * 1024;
const FAST_HALF_LIFE_S = 3;
const SLOW_HALF_LIFE_S = 12;
const MIN_WEIGHT = 0.5; // seconds of samples before the averages are trusted

// A moving average weighted by each sample's duration, halving every `halfLife` seconds of samples.
export class Ewma {
  private readonly halfLife: number;
  private estimate = 0;
  private weight = 0;

  constructor(halfLife: number) {
    this.halfLife = halfLife;
  }

  add(seconds: number, value: number): void {
    const alpha = 0.5 ** (seconds / this.halfLife);
    this.estimate = value * (1 - alpha) + alpha * this.estimate;
    this.weight += seconds;
  }

  get seconds(): number {
    return this.weight;
  }

  // The average, corrected for its start at zero.
  get value(): number {
    const zeroFactor = 1 - 0.5 ** (this.weight / this.halfLife);
    return zeroFactor > 0 ? this.estimate / zeroFactor : 0;
  }
}

export class ThroughputMeter {
  private readonly fast = new Ewma(FAST_HALF_LIFE_S);
  private readonly slow = new Ewma(SLOW_HALF_LIFE_S);
  private readonly latency = new Ewma(FAST_HALF_LIFE_S);
  total = 0; // bytes over the link in all

  // A request finished (this side's, or one the page made on the same link).
  add(t: Transfer): void {
    if (t.cached || t.bytes <= 0) return;
    this.total += t.bytes;
    this.latency.add(1, Math.max(0, t.firstByte - t.start));
    const seconds = (t.end - t.firstByte) / 1000;
    if (t.bytes < MIN_SAMPLE_BYTES || seconds <= 0) return;
    this.fast.add(seconds, t.bytes / seconds);
    this.slow.add(seconds, t.bytes / seconds);
  }

  // Bytes a second, or null before enough has been seen.
  get bytesPerSecond(): number | null {
    if (this.fast.seconds < MIN_WEIGHT) return null;
    return Math.min(this.fast.value, this.slow.value);
  }

  // The round trip in ms, or null before any request.
  get latencyMs(): number | null {
    return this.latency.seconds > 0 ? this.latency.value : null;
  }
}
