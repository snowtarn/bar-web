// Sends the package by a link of the site, which takes one file of one size and hash, once.

import { withRetries } from "../ui/retry.mjs";
import { GameFailed } from "./game-failed.mjs";

const PAUSES_MS = [5_000, 30_000, 120_000];
const ALREADY_THERE = 412;

async function sendOnce(api, claim, { blob, sha256 }, { signal, fetchFn }) {
  const { url, headers } = await api.link(claim, blob.size, sha256);
  const answer = await fetchFn(url, {
    method: "PUT",
    headers,
    body: blob,
    mode: "cors",
    credentials: "omit",
    signal,
  });
  if (!answer.ok && answer.status !== ALREADY_THERE)
    throw new GameFailed("upload", `HTTP ${answer.status}`);
}

// What the site refused stays refused, but for a pause it asks for.
const LASTING = new Set([400, 401, 403, 404, 409, 413]);

export async function upload(api, claim, file, { signal, fetchFn = fetch, sleep } = {}) {
  const attempt = () => {
    signal.throwIfAborted();
    return sendOnce(api, claim, file, { signal, fetchFn });
  };
  const retryable = (error) => !signal.aborted && !LASTING.has(error.status);
  try {
    await withRetries(attempt, { delays: PAUSES_MS, retryable, sleep });
  } catch (error) {
    signal.throwIfAborted();
    throw error.status || error instanceof GameFailed
      ? error
      : new GameFailed("upload", String(error));
  }
}
