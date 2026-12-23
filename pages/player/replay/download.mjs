// One file downloaded without ever hanging the load: retried with backoff, verified, and
// abandoned after `stallMs` of silence (not total time). A file never grows past its declared
// size or `maxBytes`, so a hostile server cannot fill the device's storage.

import { isStorageFull } from "./storage-full.mjs";

export const DEFAULT_LIMITS = {
  stallMs: 20_000,
  attempts: 4,
  backoffMs: 1000,
  maxBytes: 2 ** 30, // a file without a declared size (a replay, a map)
};

export class LoadError extends Error {
  constructor(message, { file, step, attempts, cause } = {}) {
    super(message, { cause });
    this.name = "LoadError";
    this.file = file;
    this.step = step;
    this.attempts = attempts;
  }
}

const HTTP_NOT_RETRIED = new Set([400, 401, 403, 404, 410]);

class AttemptError extends Error {
  constructor(message, { step, retry = true, cause } = {}) {
    super(message, { cause });
    this.step = step;
    this.retry = retry;
  }
}

const REAL_TIMER = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

function createWatchdog(stallMs, abort, clock) {
  let armed;
  let step = "starting";
  let fail;
  const stalled = new Promise((_, reject) => {
    fail = reject;
  });
  stalled.catch(() => {}); // rejects only when something is racing it
  const arm = () => {
    clock.clear(armed);
    armed = clock.set(() => {
      fail(new AttemptError(`no bytes for ${stallMs / 1000} s`, { step, retry: true }));
      abort(); // second: the aborted request rejects too, and must not be the error reported
    }, stallMs);
  };
  return {
    async during(name, promise) {
      step = name;
      arm();
      return Promise.race([promise, stalled]);
    },
    stop: () => clock.clear(armed),
  };
}

const byteLimit = (entry, maxBytes) => entry.size ?? maxBytes;

async function readBody(response, watchdog, sink, { onBytes, limit }) {
  const reader = response.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await watchdog.during("reading the response", reader.read());
    if (done) return;
    received += value.length;
    if (received > limit)
      throw new AttemptError(`more than ${limit} bytes`, {
        step: "reading the response",
        retry: false,
      });
    sink.write(value);
    onBytes(value.length);
  }
}

// "low" is for the music, which waits for the rest.
const priorityOf = (entry) => (entry.priority ? { priority: entry.priority } : {});

async function attempt(entry, { fetchFn, store, stallMs, maxBytes, onBytes, timer }) {
  const control = new AbortController();
  const watchdog = createWatchdog(stallMs, () => control.abort(), timer);
  let sink;
  try {
    const response = await watchdog.during(
      "waiting for the response",
      fetchFn(entry.url, { signal: control.signal, ...priorityOf(entry) }),
    );
    if (!response.ok)
      throw new AttemptError(`HTTP ${response.status}`, {
        step: "waiting for the response",
        retry: !HTTP_NOT_RETRIED.has(response.status),
      });
    sink = await watchdog.during("opening the stored file", store.open(entry));
    await readBody(response, watchdog, sink, { onBytes, limit: byteLimit(entry, maxBytes) });
    return sink.finish();
  } catch (error) {
    if (error instanceof AttemptError) throw error;
    throw new AttemptError(error?.message ?? String(error), {
      step: "downloading",
      retry: !isStorageFull(error),
      cause: error,
    });
  } finally {
    watchdog.stop();
    control.abort(); // a no-op once the body is read; frees a stalled connection
    sink?.close();
  }
}

async function verified(entry, written, store) {
  const problem = await store.verify(entry, written);
  if (problem) throw new AttemptError(problem, { step: "verifying", retry: true });
  return written;
}

// entry: {path, url, size?, md5?}. store: {open(entry) -> {write, finish() -> bytes, close},
// verify(entry, bytes) -> problem text or null}.
export async function downloadFile(entry, store, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const {
    fetchFn = fetch,
    onBytes = () => {},
    onRetry = () => {},
    sleep = delay,
    timer = REAL_TIMER,
  } = options;
  for (let n = 1; ; n++) {
    try {
      const { stallMs, maxBytes } = limits;
      const written = await attempt(entry, { fetchFn, store, stallMs, maxBytes, onBytes, timer });
      return await verified(entry, written, store);
    } catch (error) {
      if (!error.retry || n >= limits.attempts) throw loadError(entry, error, n);
      onRetry({ entry, attempt: n, error });
      await sleep(limits.backoffMs * 2 ** (n - 1));
    }
  }
}

function loadError(entry, error, attempts) {
  const tries = attempts === 1 ? "1 attempt" : `${attempts} attempts`;
  return new LoadError(`${entry.path}: ${error.message} (${error.step}; ${tries})`, {
    file: entry.path,
    step: error.step,
    attempts,
    cause: error.cause ?? error,
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
