// What the playback buffer needs of the world: a clock with timers,
// and a network that fetches a file to its end (into the browser's HTTP cache,
// where its compressed bytes stay: the decoder then reads it from there) and
// says what that transfer cost. FetchNetwork is the browser's; the tests have
// their own (testing/fake-network.ts).
import type { Priority } from "./request-plan.ts";
import type { Transfer } from "./throughput.ts";

export interface Clock {
  now(): number; // ms
  after(ms: number, run: () => void): () => void; // returns a cancel
}

export interface FetchOptions {
  signal: AbortSignal;
  priority: Priority;
  keep: boolean; // resolve with the body's bytes (else they are read and dropped)
  onProgress: () => void; // headers or a piece of the body arrived
}

export interface Fetched {
  transfer: Transfer;
  bytes: Uint8Array | null; // when `keep`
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

const PIECE_BYTES = 1 << 16;

// A body's pieces, each valid until the next is asked for: read into one buffer
// that is used again (a byte stream lets the reader bring its own), where the
// browser does; else the pieces it makes.
export function piecesOf(body: ReadableStream<Uint8Array>): () => Promise<Uint8Array | null> {
  try {
    const reader = body.getReader({ mode: "byob" });
    let buffer = new ArrayBuffer(PIECE_BYTES);
    return async () => {
      const { done, value } = await reader.read(new Uint8Array(buffer));
      if (value) buffer = value.buffer;
      return done ? null : value;
    };
  } catch {
    const reader = body.getReader();
    return async () => {
      const { done, value } = await reader.read();
      return done ? null : value;
    };
  }
}

// Reads a body to its end, each piece progress.
async function drain(body: ReadableStream<Uint8Array>, onProgress: () => void): Promise<void> {
  const read = piecesOf(body);
  while (await read()) onProgress();
}

// A body's bytes, piece by piece as they come (each piece is progress: a body that is
// read whole in one call shows none, and a large file on a slow link looks stalled).
export async function collect(
  body: ReadableStream<Uint8Array> | null,
  onProgress: () => void,
): Promise<Uint8Array> {
  const pieces: Uint8Array[] = [];
  let length = 0;
  const reader = body?.getReader();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
    if (done) break;
    pieces.push(value);
    length += value.length;
    onProgress();
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const piece of pieces) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}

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

export class FetchNetwork implements Network {
  constructor() {
    performance.setResourceTimingBufferSize?.(10_000);
  }

  async fetch(url: string, o: FetchOptions): Promise<Fetched> {
    const started = performance.now();
    const response = await fetch(url, { signal: o.signal, priority: o.priority });
    if (!response.ok) throw new HttpError(url, response.status);
    o.onProgress();
    let bytes: Uint8Array | null = null;
    if (o.keep) bytes = await collect(response.body, o.onProgress);
    else if (response.body) await drain(response.body, o.onProgress);
    return { transfer: await transferOf(url, started), bytes };
  }

  online(): boolean {
    return globalThis.navigator?.onLine ?? true;
  }
}
