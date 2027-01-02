import assert from "node:assert/strict";
import { test } from "node:test";
import { workerRun } from "./worker-run.mjs";

function started(options = {}) {
  const worker = { ended: false, postMessage() {}, terminate: () => (worker.ended = true) };
  const controller = new AbortController();
  const heard = [];
  const run = workerRun(
    () => worker,
    {},
    {
      signal: controller.signal,
      onMessage: (message) => heard.push(message),
      failure: ({ error }) => new Error(`failed: ${error}`),
      ...options,
    },
  );
  const say = (data) => worker.onmessage({ data });
  return { worker, controller, heard, run, say };
}

test("the answer ends the worker", async () => {
  const { worker, heard, run, say } = started();
  say({ progress: 1 });
  say({ done: "file" });
  assert.equal(await run, "file");
  assert.deepEqual(heard, [{ progress: 1 }]);
  assert.ok(worker.ended);
});

test("a stop ends the worker at once, with the signal's reason", async () => {
  const { worker, controller, run } = started();
  const reason = new Error("stopped");
  controller.abort(reason);
  assert.ok(worker.ended);
  await assert.rejects(run, reason);
});

test("the worker's error and the listener's end the run", async () => {
  const told = started();
  told.say({ error: "broken" });
  await assert.rejects(told.run, /failed: broken/);
  const thrown = started({
    onMessage() {
      throw new Error("desync");
    },
  });
  thrown.say({ progress: 1 });
  await assert.rejects(thrown.run, /desync/);
});
