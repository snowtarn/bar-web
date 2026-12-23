// What the decoder waited for, and for how long: the stretches it spent
// waiting for a file's bytes (a chunk, or a track in it) or decoding, each
// kept when it lasted at least MIN_MS. A playback stall is then explained by
// what overlapped it (the page's debug log, the playback measurements). Times
// are milliseconds since the epoch, so that the page's and the worker's agree.
import type { Track } from "../format/manifest.ts";

type WaitKind = "chunk" | Track | "decode";

export interface Wait {
  kind: WaitKind;
  file: string;
  start: number;
  end: number;
}

const MIN_MS = 20;
const MAX_KEPT = 200; // between two reports

const epochNow = () => performance.timeOrigin + performance.now();

export class WaitLog {
  private kept: Wait[] = [];
  private readonly now: () => number;

  constructor(now: () => number = epochNow) {
    this.now = now;
  }

  // Awaits `promise`, noting the wait if it was long.
  async around<T>(kind: WaitKind, file: string, promise: Promise<T>): Promise<T> {
    const start = this.now();
    try {
      return await promise;
    } finally {
      this.note(kind, file, start, this.now());
    }
  }

  note(kind: WaitKind, file: string, start: number, end: number): void {
    if (end - start < MIN_MS || this.kept.length >= MAX_KEPT) return;
    this.kept.push({ kind, file, start: Math.round(start), end: Math.round(end) });
  }

  // The waits noted since the last call.
  take(): Wait[] {
    const out = this.kept;
    this.kept = [];
    return out;
  }

  get time(): number {
    return this.now();
  }
}
