// What the playback buffer knows, as a plain object (it crosses from
// the decoder's worker to the page as it is), and a value that tells its
// listeners when it changes.

export type BufferState =
  | "starting" // filling before playback starts (or after a seek)
  | "playing"
  | "buffering" // ran low: playback waits until enough is held again
  | "retrying" // a file playback needs failed; asked again after a pause
  | "too-slow" // playing, but the link is slower than the stream needs at this speed
  | "offline"; // the browser says it is offline; retrying

export interface BufferStatus {
  state: BufferState;
  holding: boolean; // playback is held until enough is buffered
  speed: number;
  paused: boolean; // by the viewer
  visible: boolean;
  aheadSeconds: number; // game seconds held ahead of the play head, in a row
  ranges: [number, number][]; // frames held (first, last), merged
  throughputMbit: number | null; // measured, smoothed and conservative; null before enough was seen
  latencyMs: number | null;
  needMbit: number; // what the stream needs from here at this speed (the next minute)
  heaviest: { frame: number; mbit: number } | null; // the heaviest chunk ahead, its rate at speed 1
  sustainableSpeed: number | null; // the highest speed the link keeps up with from here
  waitSeconds: number | null; // while held: the expected wait until playback goes on
  inFlight: number;
  bytesDownloaded: number; // over the link, compressed
  bytesHeld: number; // compressed chunk files held from the play head on
  bytesInMemory: number; // what the files kept for their reader take in the page's memory
  budgetBytes: number;
  rebuffers: number;
  retries: number;
  lastError: string | null;
}

type Listener<T> = (value: T, previous: T) => void;

// A value with listeners, told of every new value that `differs` from the last.
export class Watched<T> {
  private current: T;
  private readonly listeners = new Set<Listener<T>>();
  private readonly differs: (a: T, b: T) => boolean;

  constructor(initial: T, differs: (a: T, b: T) => boolean) {
    this.current = initial;
    this.differs = differs;
  }

  get value(): T {
    return this.current;
  }

  set(next: T): void {
    const previous = this.current;
    if (!this.differs(previous, next)) return;
    this.current = next;
    for (const listener of this.listeners) listener(next, previous);
  }

  // Returns a function that stops listening.
  listen(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

// Two statuses differ when any field does (ranges and the heaviest chunk by value).
export function statusDiffers(a: BufferStatus, b: BufferStatus): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}
