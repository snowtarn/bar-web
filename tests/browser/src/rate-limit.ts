// A fixed-window rate limit per key (a client address): at most `max` posts in each
// `windowMs`. The keys it knows are bounded: expired windows are dropped when the table
// is full, and a full table of live windows refuses new keys rather than grow.
interface RateLimitOptions {
  max: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}

export type Verdict = { allowed: true } | { allowed: false; retryAfterMs: number };

interface Window {
  start: number;
  count: number;
}

export class RateLimit {
  private readonly windows = new Map<string, Window>();
  private readonly options: Required<RateLimitOptions>;

  constructor(options: RateLimitOptions) {
    this.options = {
      max: options.max,
      windowMs: options.windowMs,
      maxKeys: options.maxKeys ?? 10_000,
      now: options.now ?? Date.now,
    };
  }

  check(key: string): Verdict {
    const { max, windowMs, now } = this.options;
    const time = now();
    const current = this.windowOf(key, time);
    if (!current) return { allowed: false, retryAfterMs: windowMs };
    if (current.count >= max)
      return { allowed: false, retryAfterMs: current.start + windowMs - time };
    current.count++;
    return { allowed: true };
  }

  // The key's live window (a new one if it has none), or null if there is no room for a key.
  private windowOf(key: string, time: number): Window | null {
    const known = this.windows.get(key);
    if (known && time - known.start < this.options.windowMs) return known;
    if (!known && this.windows.size >= this.options.maxKeys) this.dropExpired(time);
    if (!known && this.windows.size >= this.options.maxKeys) return null;
    const fresh = { start: time, count: 0 };
    this.windows.set(key, fresh);
    return fresh;
  }

  private dropExpired(time: number): void {
    for (const [key, window] of this.windows)
      if (time - window.start >= this.options.windowMs) this.windows.delete(key);
  }
}
