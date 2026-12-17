// A run's deadline counts from the start of the run, so that a run stuck before the engine
// starts (downloading its files, say) still reports where it was.

import { seconds } from "./waits.mjs";

// What the page reports when its deadline passes.
export function deadlineError(limit, status) {
  return `deadline of ${limit} s reached: ${status}`;
}

// Resolves with the deadline's error after `limit` seconds (never, for null).
export function deadline(limit, run) {
  if (limit === null) return new Promise(() => {});
  return seconds(limit).then(() => ({ error: deadlineError(limit, run.status) }));
}
