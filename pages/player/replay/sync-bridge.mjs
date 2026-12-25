// A blocking call to another thread, for the engine's synchronous file system calls: the
// serving thread asks a helper worker (download.mjs timeouts and retries) and sleeps in
// Atomics.wait until the answer is in shared memory. Only that thread blocks.
// Shared memory: four Int32 control words (state, chunk length, total length, beat) and a chunk
// buffer. Each chunk of at most CHUNK bytes is handed over and acknowledged, so memory stays
// small however big the file is.

export const CHUNK = 1 << 20;
const STATE = 0;
const LENGTH = 1;
const TOTAL = 2;
const BEAT = 3; // rises while the helper works on an answer
const BEAT_MS = 1000;
const FREE = 0; // the caller has taken what was there, or nothing was handed over yet
const CHUNK_READY = 1;
const FAILED = 2;

export function createShared() {
  return {
    control: new Int32Array(new SharedArrayBuffer(4 * Int32Array.BYTES_PER_ELEMENT)),
    data: new Uint8Array(new SharedArrayBuffer(CHUNK)),
  };
}

export class BridgeError extends Error {
  constructor(message, { file, step, reason } = {}) {
    super(message);
    this.name = "BridgeError";
    this.file = file;
    this.step = step;
    this.reason = reason; // load-error.mjs
  }
}

// The calling side: send(request) posts to the helper; call(request) -> Uint8Array, blocking.
// A helper without a beat for `timeoutMs` ends the call with an error. One that waits for a lost
// connection is waited for.
export function createCaller({ control, data }, send, { timeoutMs = 300_000 } = {}) {
  const wait = () => {
    const beat = Atomics.load(control, BEAT);
    const timedOut = Atomics.wait(control, STATE, FREE, timeoutMs) === "timed-out";
    if (timedOut && Atomics.load(control, BEAT) === beat)
      throw new BridgeError(`the helper did not answer in ${timeoutMs / 1000} s`, {
        step: "waiting for the helper",
      });
  };
  return (request) => {
    Atomics.store(control, STATE, FREE);
    send(request);
    let result = null;
    let at = 0;
    do {
      while (Atomics.load(control, STATE) === FREE) wait();
      const state = Atomics.load(control, STATE);
      const length = Atomics.load(control, LENGTH);
      if (state === FAILED) throw failure(data.slice(0, length));
      result ??= new Uint8Array(Atomics.load(control, TOTAL));
      result.set(data.subarray(0, length), at);
      at += length;
      Atomics.store(control, STATE, FREE);
      Atomics.notify(control, STATE);
    } while (at < result.length);
    return result;
  };
}

function failure(bytes) {
  const { message, ...details } = JSON.parse(new TextDecoder().decode(bytes));
  return new BridgeError(message, details);
}

export function serve({ control, data }, listen, answer) {
  const hand = (state, length, total = 0) => {
    Atomics.store(control, LENGTH, length);
    Atomics.store(control, TOTAL, total);
    Atomics.store(control, STATE, state);
    Atomics.notify(control, STATE);
  };
  // the helper may block here; it has nothing else to do
  const untilFree = () => {
    while (Atomics.load(control, STATE) !== FREE) Atomics.wait(control, STATE, CHUNK_READY);
  };
  listen(async (request) => {
    let bytes;
    const beating = setInterval(() => Atomics.add(control, BEAT, 1), BEAT_MS);
    try {
      bytes = await answer(request);
    } catch (error) {
      const text = JSON.stringify({
        message: error?.message ?? String(error),
        file: error?.file,
        step: error?.step,
        reason: error?.reason,
      });
      const encoded = new TextEncoder().encode(text).subarray(0, CHUNK);
      data.set(encoded);
      return hand(FAILED, encoded.length);
    } finally {
      clearInterval(beating);
    }
    let at = 0;
    do {
      const n = Math.min(CHUNK, bytes.length - at);
      data.set(bytes.subarray(at, at + n));
      hand(CHUNK_READY, n, bytes.length);
      at += n;
      untilFree();
    } while (at < bytes.length);
  });
}
