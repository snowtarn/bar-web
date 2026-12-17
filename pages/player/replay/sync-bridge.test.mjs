import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { BridgeError, CHUNK, createCaller, createShared } from "./sync-bridge.mjs";

// A helper thread that answers a request {size} with `size` bytes counting up, and a request
// {fail} with an error.
function startHelper(shared) {
  const worker = new Worker(
    new URL("../../../tests/fixtures/player/sync-bridge-helper.mjs", import.meta.url),
    {
      workerData: shared,
    },
  );
  return {
    call: createCaller(shared, (request) => worker.postMessage(request), { timeoutMs: 5000 }),
    stop: () => worker.terminate(),
  };
}

const expected = (size) => Uint8Array.from({ length: size }, (_, i) => i % 251);

test("a call returns the helper's bytes", async () => {
  const shared = createShared();
  const helper = startHelper(shared);
  for (const size of [0, 1, 1000, CHUNK, CHUNK + 1, 3 * CHUNK + 7]) {
    assert.deepEqual(helper.call({ size }), expected(size), `size ${size}`);
  }
  await helper.stop();
});

test("a failure of the helper reaches the caller with the file and the step", async () => {
  const helper = startHelper(createShared());
  assert.throws(
    () => helper.call({ fail: "pool/ab/cd.gz" }),
    (error) =>
      error instanceof BridgeError &&
      error.file === "pool/ab/cd.gz" &&
      error.step === "downloading" &&
      /HTTP 404/.test(error.message),
  );
  assert.deepEqual(helper.call({ size: 5 }), expected(5), "the next call works");
  await helper.stop();
});

test("a helper that never answers ends the call after the timeout", async () => {
  const shared = createShared();
  const call = createCaller(shared, () => {}, { timeoutMs: 100 });
  assert.throws(call.bind(null, {}), /did not answer in 0.1 s/);
});
