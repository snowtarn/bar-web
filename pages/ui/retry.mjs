// A load asked again with back-off. After the last of `delays` the error goes to the caller.

const BACKOFF_MS = [1000, 2000, 4000];

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetries(
  attempt,
  { delays = BACKOFF_MS, retryable = () => true, onWait = () => {}, sleep = pause } = {},
) {
  for (let tried = 0; ; tried++) {
    try {
      return await attempt(tried);
    } catch (error) {
      if (tried >= delays.length || !retryable(error)) throw error;
      onWait(delays[tried], error);
      await sleep(delays[tried]);
    }
  }
}
