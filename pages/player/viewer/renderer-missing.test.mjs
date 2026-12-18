import assert from "node:assert/strict";
import { test } from "node:test";
import { rendererMissing } from "./renderer-missing.mjs";

const started = (renderer, message = null) => Promise.resolve({ choice: { renderer, message } });

// Whether `promise` settles within a few turns of the event loop, and to what.
async function settled(promise) {
  const pending = Symbol("pending");
  return Promise.race([promise, new Promise((r) => setTimeout(() => r(pending), 10))]).then(
    (value) => (value === pending ? "pending" : value),
  );
}

test("no renderer gives the reason", async () => {
  assert.equal(await settled(rendererMissing(started(null, "no WebGL2"))), "no WebGL2");
});

test("a renderer never resolves", async () => {
  assert.equal(await settled(rendererMissing(started("webgl2"))), "pending");
});

test("a failed start never resolves", async () => {
  assert.equal(await settled(rendererMissing(Promise.reject(new Error("lost")))), "pending");
});
