import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { BridgeError, CHUNK, createCaller, createShared } from "./sync-bridge.mjs";

// A helper thread that answers a request {size} with `size` bytes counting up, and a request
// {fail} with an error.
function startHelper(t, shared, { timeoutMs = 5000 } = {}) {
  const worker = new Worker(
    new URL("../../../tests/fixtures/player/sync-bridge-helper.mjs", import.meta.url),
    {
      workerData: shared,
    },
  );
  t.after(() => worker.terminate()); // after a failure too, or the run would never end
  return createCaller(shared, (request) => worker.postMessage(request), { timeoutMs });
}

const expected = (size) => Uint8Array.from({ length: size }, (_, i) => i % 251);

test("a call returns the helper's bytes", (t) => {
  const call = startHelper(t, createShared());
  for (const size of [0, 1, 1000, CHUNK, CHUNK + 1, 3 * CHUNK + 7]) {
    assert.deepEqual(call({ size }), expected(size), `size ${size}`);
  }
});

test("a failure of the helper reaches the caller with the file and the step", (t) => {
  const call = startHelper(t, createShared());
  assert.throws(
    () => call({ fail: "pool/ab/cd.gz" }),
    (error) =>
      error instanceof BridgeError &&
      error.file === "pool/ab/cd.gz" &&
      error.step === "downloading" &&
      /HTTP 404/.test(error.message),
  );
  assert.deepEqual(call({ size: 5 }), expected(5), "the next call works");
});

test("a helper that never answers ends the call after the timeout", async () => {
  const shared = createShared();
  const call = createCaller(shared, () => {}, { timeoutMs: 100 });
  assert.throws(call.bind(null, {}), /did not answer in 0.1 s/);
});

test("a helper at work is waited for past the timeout", (t) => {
  const call = startHelper(t, createShared(), { timeoutMs: 1500 });
  assert.deepEqual(call({ size: 5, afterMs: 4000 }), expected(5));
});
