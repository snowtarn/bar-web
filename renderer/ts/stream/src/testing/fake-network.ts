// A clock and a network the tests move by hand, for the playback buffer.
import {
  type Clock,
  type Fetched,
  type FetchOptions,
  HttpError,
  type Network,
} from "../fetch/network.ts";
import type { Kept } from "../fetch/packed.ts";

export class FakeClock implements Clock {
  time = 0;
  private timers: { at: number; run: () => void; live: boolean }[] = [];

  now(): number {
    return this.time;
  }

  after(ms: number, run: () => void): () => void {
    const timer = { at: this.time + ms, run, live: true };
    this.timers.push(timer);
    return () => {
      timer.live = false;
    };
  }

  // Moves the clock on by `ms`, running each timer due on the way.
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const next = this.timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.time = Math.max(this.time, next.at);
      next.live = false;
      next.run();
    }
    this.timers = this.timers.filter((t) => t.live);
    this.time = end;
  }
}

interface FakeRequest {
  name: string; // the file, from its URL
  options: FetchOptions;
  started: number;
  resolve: (f: Fetched) => void;
  reject: (e: Error) => void;
}

// Lets promise callbacks run (the buffer reacts to a fetch's end in one).
export const settle = () => new Promise((resolve) => setImmediate(resolve));

export class FakeNetwork implements Network {
  readonly requests: FakeRequest[] = [];
  isOnline = true;
  private readonly clock: FakeClock;

  constructor(clock: FakeClock) {
    this.clock = clock;
  }

  fetch(url: string, options: FetchOptions): Promise<Fetched> {
    return new Promise((resolve, reject) => {
      const request = { name: url, options, started: this.clock.now(), resolve, reject };
      this.requests.push(request);
      options.signal.addEventListener("abort", () => reject(new Error("aborted")));
    });
  }

  online(): boolean {
    return this.isOnline;
  }

  // The requests not answered yet, by file name.
  get open(): string[] {
    return this.pending().map((r) => r.name);
  }

  pending(): FakeRequest[] {
    return this.requests.filter(
      (r) => !r.options.signal.aborted && !(r as { done?: boolean }).done,
    );
  }

  private take(name: string): FakeRequest {
    const r = this.pending().find((p) => p.name === name);
    if (!r) throw new Error(`no open request for ${name} (open: ${this.open.join(", ")})`);
    (r as { done?: boolean }).done = true;
    return r;
  }

  // Answers `name` with `bytes` over the link, its body from `firstByte` to now.
  // (`kept`: the file handed over, its bytes or as it was packed.)
  finish(
    name: string,
    bytes: number,
    firstByte = this.clock.now(),
    kept: Kept | Kept["bytes"] = new Uint8Array(bytes),
  ): void {
    const r = this.take(name);
    const transfer = { bytes, start: r.started, firstByte, end: this.clock.now(), cached: false };
    r.resolve({
      transfer,
      kept: kept instanceof Uint8Array ? { bytes: kept, packed: false } : kept,
    });
  }

  fail(name: string, error: Error = new Error("network error")): void {
    this.take(name).reject(error);
  }

  refuse(name: string, status = 404): void {
    this.fail(name, new HttpError(name, status));
  }
}
