// What the playback buffer needs of the world: a clock with timers,
// and a network that fetches a file to its end (into the browser's HTTP cache,
// where its compressed bytes stay too), hands over its bytes, packed again if they
// are to wait (packed.ts), and says what that transfer cost. FetchNetwork is the browser's; the tests have
// their own (testing/fake-network.ts).
import { collect } from "./body.ts";
import { canPack, type Kept, pack } from "./packed.ts";
import type { Priority } from "./request-plan.ts";
import type { Transfer } from "./throughput.ts";

export interface Clock {
  now(): number; // ms
  after(ms: number, run: () => void): () => void; // returns a cancel
}

export interface FetchOptions {
  signal: AbortSignal;
  priority: Priority;
  asItIs: () => boolean; // its bytes are kept without packing them again (asked once they are here)
  onProgress: () => void; // headers or a piece of the body arrived, or a piece was packed
}

export interface Fetched {
  transfer: Transfer;
  kept: Kept | null; // null: not kept (its reader reads it from the browser's HTTP cache)
}

// A failure the server answered (as against the link failing): `status` is its HTTP status.
export class HttpError extends Error {
  readonly status: number;

  constructor(url: string, status: number) {
    super(`${url}: HTTP ${status}`);
    this.status = status;
  }
}

export interface Network {
  fetch(url: string, options: FetchOptions): Promise<Fetched>;
  online(): boolean;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  after: (ms, run) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
};

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

// The transfer as the browser's resource timing saw it (compressed bytes; 0 from the
// cache). Its entry may come a task after the body's end.
async function transferOf(url: string, started: number): Promise<Transfer> {
  let e: PerformanceResourceTiming | undefined;
  for (let tries = 0; tries < 3 && !e; tries++) {
    e = (performance.getEntriesByName(url, "resource") as PerformanceResourceTiming[]).find(
      (entry) => entry.startTime >= started - 1,
    );
    if (!e) await nextTask();
  }
  if (!e) return { bytes: 0, start: 0, firstByte: 0, end: 0, cached: true };
  return transferOfEntry(e);
}

// A resource timing entry as a transfer, its times in ms since the epoch (so that the
// page's and the worker's can be compared).
export function transferOfEntry(e: PerformanceResourceTiming): Transfer {
  const at = (t: number) => performance.timeOrigin + t;
  return {
    bytes: e.encodedBodySize,
    start: at(e.requestStart || e.startTime),
    firstByte: at(e.responseStart),
    end: at(e.responseEnd),
    cached: e.transferSize === 0,
  };
}

async function keptOf(bytes: Uint8Array<ArrayBuffer>, o: FetchOptions): Promise<Kept | null> {
  if (o.asItIs()) return { bytes, packed: false };
  return canPack() ? pack(bytes, o.onProgress) : null;
}

export class FetchNetwork implements Network {
  constructor() {
    performance.setResourceTimingBufferSize?.(10_000);
  }

  async fetch(url: string, o: FetchOptions): Promise<Fetched> {
    const started = performance.now();
    const response = await fetch(url, { signal: o.signal, priority: o.priority });
    if (!response.ok) throw new HttpError(url, response.status);
    o.onProgress();
    const bytes = await collect(response.body, o.onProgress);
    // timed before the packing: that is no part of the link's speed
    const transfer = await transferOf(url, started);
    return { transfer, kept: await keptOf(bytes, o) };
  }

  online(): boolean {
    return globalThis.navigator?.onLine ?? true;
  }
}
