// A ground whose files failed to load (a dropped connection, a busy data host) is tried again
// later, in the background: the minimap is drawn meanwhile. One that failed for want of a
// connection gets one more try when the browser says it is online again.

// The waits before each new try.
const GROUND_RETRY_MS = [10_000, 60_000, 300_000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const nextOnline = (target) =>
  new Promise((resolve) => target.addEventListener("online", resolve, { once: true }));

// A fetch with no answer rejects with a TypeError. An answer such as 404 does not.
export const failedGround = (error) => ({
  error: `${error}`,
  noConnection: error instanceof TypeError,
});

/** After each of `delaysMs`, `retry()` (resolving when it is done) while `ground()` has an error;
 * then once more at `target`'s next "online" event if it is for want of a connection. */
export async function retryWhileFailing(
  ground,
  retry,
  { delaysMs = GROUND_RETRY_MS, wait = sleep, target = globalThis } = {},
) {
  for (const ms of delaysMs) {
    if (!ground()?.error) return;
    await wait(ms);
    if (ground()?.error) await retry();
  }
  if (!ground()?.noConnection) return;
  await nextOnline(target);
  if (ground()?.noConnection) await retry();
}
