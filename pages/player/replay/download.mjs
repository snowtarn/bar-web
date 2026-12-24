// One file downloaded without ever hanging the load. A broken answer is asked again after a pause
// that doubles, and goes on where it stopped (parts.mjs). While the line is lost for every file of
// the load (line.mjs) the file waits for as long as it takes; only failures of its own count, and
// `attempts` of them end it with a LoadError. A file never grows past its declared size or
// `maxBytes`, so a hostile server cannot fill the device's storage.

import { createLine, Stalled } from "./line.mjs";
import { AttemptError, LoadError } from "./load-error.mjs";
import { createParts } from "./parts.mjs";
import { isStorageFull } from "./storage-full.mjs";

export const DEFAULT_LIMITS = {
  attempts: 4,
  backoffMs: 1000,
  maxPauseMs: 5000,
  maxBytes: 2 ** 30, // a file without a declared size (a replay, a map)
};

const HTTP_NOT_RETRIED = new Set([400, 401, 403, 404, 410]);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A failure of its own, not the line's: the server answered, or others got bytes meanwhile while
// this one got no further.
const isOwn = (error, { further, heard }) =>
  error.reason !== "network" || (!(error.cause instanceof Stalled) && !further && heard);

// Runs `once` until it succeeds. `reach()`: how far the work has come, in any unit. `signal`: the
// work is not wanted any more.
export async function persist(
  once,
  { line, limits = {}, sleep = delay, reach = () => 0, onRetry = () => {}, signal },
) {
  const { attempts, backoffMs, maxPauseMs } = { ...DEFAULT_LIMITS, ...limits };
  const leave = line.enter();
  let failures = 0;
  let furthest = 0;
  let pause = backoffMs;
  try {
    for (let n = 1; ; n++) {
      const before = line.count();
      try {
        return await once();
      } catch (error) {
        const further = reach() > furthest;
        furthest = Math.max(furthest, reach());
        if (isOwn(error, { further, heard: line.count() > before })) failures++;
        Object.assign(error, { attempts: n });
        if (!error.retry || failures >= attempts || signal?.aborted) throw error;
        onRetry({ attempt: n, error, failures });
        if (further) pause = backoffMs;
        await sleep(pause);
        if (signal?.aborted) throw error;
        pause = Math.min(2 * pause, maxPauseMs);
      }
    }
  } finally {
    leave();
  }
}

// What the network gives, or a failure of the step it was in.
async function fromNetwork(step, line, promise) {
  try {
    const got = await line.within(promise);
    line.heard();
    return got;
  } catch (cause) {
    throw new AttemptError(cause?.message ?? String(cause), { reason: "network", step, cause });
  }
}

function checkStatus({ ok, status }) {
  if (ok) return;
  const missing = HTTP_NOT_RETRIED.has(status);
  throw new AttemptError(`HTTP ${status}`, {
    reason: missing ? "missing" : "server",
    step: "waiting for the response",
    retry: !missing,
  });
}

// "low" is for what waits for the rest. The browser's cache is passed by for the rest of a file:
// it may hold the start of the answer that broke off.
function requestOf(entry, from, signal) {
  return {
    signal,
    ...(entry.priority ? { priority: entry.priority } : {}),
    ...(from > 0 ? { headers: { range: `bytes=${from}-` }, cache: "no-store" } : {}),
  };
}

async function attempt(entry, parts, { fetchFn, line, signal }) {
  const control = new AbortController();
  if (signal?.aborted) control.abort();
  signal?.addEventListener("abort", () => control.abort(), { signal: control.signal });
  const from = parts.from();
  try {
    const answer = fetchFn(entry.url, requestOf(entry, from, control.signal));
    const response = await fromNetwork("waiting for the response", line, answer);
    checkStatus(response);
    await parts.begin(response, from);
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await fromNetwork("reading the response", line, reader.read());
      if (done) return parts.finish();
      parts.write(value);
    }
  } finally {
    control.abort(); // a no-op once the body is read; frees a stalled connection
  }
}

async function verified(entry, written, store) {
  const problem = await store.verify(entry, written);
  if (problem) throw new AttemptError(problem, { reason: "content", step: "verifying" });
  return written;
}

// Any other error is of the store.
function asAttemptError(error) {
  if (error instanceof AttemptError) return error;
  return new AttemptError(error?.message ?? String(error), {
    reason: "storage",
    step: "storing the file",
    retry: !isStorageFull(error),
    cause: error,
  });
}

// entry: {path, url, size?, md5?}. store: {open(entry) -> {write, finish() -> bytes, close},
// verify(entry, bytes) -> problem text or null}. options.line: shared by the files of a load;
// options.signal: ends the download.
export async function downloadFile(entry, store, options = {}) {
  const { fetchFn = fetch, onBytes = () => {}, onRetry = () => {}, sleep, signal } = options;
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const line = options.line ?? createLine(limits);
  const parts = createParts(entry, store, { limit: entry.size ?? limits.maxBytes, onBytes });
  const once = async () => {
    try {
      return await verified(entry, await attempt(entry, parts, { fetchFn, line, signal }), store);
    } catch (error) {
      throw asAttemptError(error);
    }
  };
  const again = (failure) => {
    // a server that refuses to go on is asked for the whole file
    if (failure.error.reason === "content" || failure.failures > 1) parts.drop();
    onRetry({ entry, ...failure });
  };
  try {
    const reach = parts.received;
    return await persist(once, { line, limits, sleep, reach, onRetry: again, signal });
  } catch (error) {
    throw loadError(entry, error);
  } finally {
    parts.close();
  }
}

function loadError(entry, error) {
  const { attempts, reason, step } = error;
  const tries = attempts === 1 ? "1 attempt" : `${attempts} attempts`;
  return new LoadError(`${entry.path}: ${error.message} (${step}; ${tries})`, {
    file: entry.path,
    step,
    attempts,
    reason,
    cause: error.cause ?? error,
  });
}
