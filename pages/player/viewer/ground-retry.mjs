// A ground whose files failed to load (a dropped connection, a busy data host) is tried again
// later, in the background: the minimap is drawn meanwhile.

// The waits before each new try.
const GROUND_RETRY_MS = [10_000, 60_000, 300_000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** After each of `delaysMs`, `retry()` (resolving when it is done) while `failed()`. */
export async function retryWhileFailing(failed, retry, delaysMs = GROUND_RETRY_MS, wait = sleep) {
  for (const ms of delaysMs) {
    if (!failed()) return;
    await wait(ms);
    if (failed()) await retry();
  }
}
