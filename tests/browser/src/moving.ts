// A wait that follows progress. Work may be slow as long as something moves; it is given up soon
// once nothing has moved for a stated time. Something moved when a count reached a value it never
// had, or when a line was said that was never said before (its times and rates left out: a page
// that only counts its seconds stands still). Knows nothing of pages: page-watch.ts looks at one.
import { setTimeout as sleep } from "node:timers/promises";

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<unknown>;
}

export const REAL_CLOCK: Clock = { now: () => performance.now(), sleep: (ms) => sleep(ms) };

// What one look saw.
export interface Seen {
  counts: Record<string, number>;
  said: string[];
}

export interface Limits {
  stillMs: number; // given up once nothing moved for this long
  limitMs: number; // the most the work may take, moving or not
}

const POLL_MS = 1000;
const TELL_MS = 60_000; // moving work says so this often: silence means it stands still

const TIMES = [
  /\b\d+:\d+(:\d+)?(\.\d+)?\b/g, // a clock
  /\babout \d+ (min|s)( \d+ s)? left\b/g,
  /[+]?\d+ min \d+ s\b/g,
  /[+]?\b\d+(\.\d+)? ?(ms|s|min)\b/g,
  /\b\d+(\.\d+)? [KM]i?B\/s/g, // a rate falls while nothing arrives
];

export const withoutTimes = (line: string): string =>
  TIMES.reduce((text, time) => text.replace(time, "…"), line).trim();

// Remembers what was seen, and says whether a look saw something new.
export class Movement {
  last = "nothing";
  readonly #most = new Map<string, number>();
  readonly #said = new Set<string>();

  see({ counts, said }: Seen): boolean {
    const higher = Object.entries(counts).filter(([name, n]) => n > (this.#most.get(name) ?? 0));
    for (const [name, n] of higher) this.#most.set(name, n);
    const fresh = said.filter((line) => line && !this.#said.has(withoutTimes(line)));
    for (const line of fresh) this.#said.add(withoutTimes(line));
    const news = [...higher.map(([name, n]) => `${name} ${n}`), ...fresh];
    if (news.length > 0) this.last = news.join(", ").slice(0, 300);
    return news.length > 0;
  }
}

export class GivenUp extends Error {}

const inSeconds = (ms: number) => `${Math.round(ms / 1000)} s`;

export interface Watching {
  look: () => Seen; // answers at once; throws when there is nothing left to wait for
  limits: Limits;
  clock?: Clock;
  tell?: (line: string) => void;
  onStill?: (ms: number) => void; // how long it has stood still, at every look
}

// The work's result, or GivenUp when it stood still or took too long, or what `look` threw.
export async function whileMoving<T>(work: Promise<T>, watching: Watching): Promise<T> {
  const running = { over: false };
  work.catch(() => {}); // it may fail after it was given up
  try {
    return await Promise.race([work, watch(watching, running)]);
  } finally {
    running.over = true;
  }
}

async function watch(watching: Watching, running: { over: boolean }): Promise<never> {
  const { look, limits, clock = REAL_CLOCK, tell = () => {}, onStill = () => {} } = watching;
  const movement = new Movement();
  const started = clock.now();
  let [before, movedAt, toldAt, still] = [started, started, started, 0];
  for (;;) {
    await clock.sleep(POLL_MS);
    if (running.over) return new Promise(() => {});
    const now = clock.now();
    // Time in which this process did not run either (a busy or sleeping machine) is not held
    // against the work.
    still += Math.min(now - before, 2 * POLL_MS);
    before = now;
    if (movement.see(look())) {
      [still, movedAt] = [0, now];
      if (now - toldAt >= TELL_MS) {
        tell(`moving after ${inSeconds(now - started)}: ${movement.last}`);
        toldAt = now;
      }
    }
    onStill(still);
    const seen = `last moved at ${inSeconds(movedAt - started)}: ${movement.last}`;
    if (still >= limits.stillMs)
      throw new GivenUp(`nothing moved for ${inSeconds(still)}; ${seen}`);
    if (now - started >= limits.limitMs)
      throw new GivenUp(`not done after ${inSeconds(now - started)}; ${seen}`);
  }
}
