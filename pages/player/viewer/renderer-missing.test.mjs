import assert from "node:assert/strict";
import { test } from "node:test";
import { rendererMissing, stopUndrawn } from "./renderer-missing.mjs";

const started = (renderer, message = null) => Promise.resolve({ choice: { renderer, message } });

// Whether `promise` settles within a few turns of the event loop, and to what.
async function settled(promise) {
  const pending = Symbol("pending");
  return Promise.race([promise, new Promise((r) => setTimeout(() => r(pending), 10))]).then(
    (value) => (value === pending ? "pending" : value),
  );
}

// The reason it resolves to, and how often the engine was stopped.
async function check(start) {
  let stops = 0;
  const why = await settled(rendererMissing(start, () => stops++));
  return { why, stops };
}

test("no renderer stops the engine and gives the reason", async () => {
  assert.deepEqual(await check(started(null, "no WebGL2")), { why: "no WebGL2", stops: 1 });
});

test("a renderer leaves the engine running", async () => {
  assert.deepEqual(await check(started("webgl2")), { why: "pending", stops: 0 });
});

test("a failed start leaves the engine to the viewer", async () => {
  assert.deepEqual(await check(Promise.reject(new Error("lost"))), { why: "pending", stops: 0 });
});

test("stopping ends the worker and takes the load screen away", () => {
  const calls = [];
  const worker = { terminate: () => calls.push("terminate") };
  const run = {
    loadStop: () => calls.push("loader"),
    loadScreen: { remove: () => calls.push("screen") },
  };
  stopUndrawn(worker, run)();
  assert.deepEqual(calls, ["terminate", "loader", "screen"]);
  assert.equal(run.loadScreen, null);
});
