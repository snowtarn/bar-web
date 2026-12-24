// Test support: how many bytes of the JavaScript heap a function allocates per
// call, for tests that pin "nothing is allocated per call" (the renderer's
// per-frame code). V8 counts every byte it has allocated, in steps of the
// allocation buffer (tens of KB), so a round is long enough that a step is
// under a byte per call; the function is run until it is optimised first and
// the least of a few rounds is kept.
//
// V8 optimises in threads of its own, which a busy machine may leave waiting past all rounds.
// Here it does so at once, in the test's own thread.
import { getHeapStatistics, setFlagsFromString } from "node:v8";

setFlagsFromString("--no-concurrent-recompilation");
setFlagsFromString("--no-concurrent-sparkplug");

const WARM_ROUNDS = 3;
const ROUNDS = 5;
const CALLS = 200_000;
const TRIES_AGAIN = 3;
const PAUSE_MS = 100;

function round(fn: () => void, calls: number): number {
  const before = getHeapStatistics().total_allocated_bytes;
  for (let i = 0; i < calls; i++) fn();
  return (getHeapStatistics().total_allocated_bytes - before) / calls;
}

/**
 * Calls per round for a drawn frame: it allocates hundreds of bytes and takes
 * microseconds, so 20,000 calls measure it within a few percent above the
 * long rounds' value (264 against 267 to 273 bytes on the conformance dump).
 */
export const FRAME_CALLS = 20_000;

/** What counts as "allocates nothing": a few bytes of the meter's own noise per call. */
export const NO_ALLOCATION = 4;

/**
 * The heap bytes one call of `fn` allocates (the least over a few rounds of `calls` calls).
 * On a busy machine the optimised code can come after those rounds. So a function over its
 * `budget` is measured again after a pause: one that really allocates more will still do so.
 */
export function bytesPerCall(fn: () => void, calls = CALLS, budget = NO_ALLOCATION): number {
  for (let i = 0; i < WARM_ROUNDS; i++) round(fn, calls);
  let least = leastOfRounds(fn, calls);
  for (let i = 0; i < TRIES_AGAIN && least >= budget; i++) {
    pause(PAUSE_MS);
    least = Math.min(least, leastOfRounds(fn, calls));
  }
  return least;
}

function leastOfRounds(fn: () => void, calls: number): number {
  return Math.min(...Array.from({ length: ROUNDS }, () => round(fn, calls)));
}

// Leaves the processor to V8's compiler thread.
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** The heap bytes one run of `fn` allocates (one run: for code that runs once, cold). */
export function allocatedBy(fn: () => void): number {
  const before = getHeapStatistics().total_allocated_bytes;
  fn();
  return getHeapStatistics().total_allocated_bytes - before;
}
