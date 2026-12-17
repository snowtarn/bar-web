import assert from "node:assert/strict";
import { test } from "node:test";
import { withRetries } from "./retry.mjs";

// An attempt that fails `failures` times with `error`, then answers "ok"; it counts its calls.
function flaky(failures, error = new Error("down")) {
  const attempt = async () => {
    attempt.calls++;
    if (attempt.calls <= failures) throw error;
    return "ok";
  };
  attempt.calls = 0;
  return attempt;
}

const options = (over = {}) => {
  const waits = [];
  return {
    waits,
    delays: [10, 20, 40],
    sleep: async () => {},
    onWait: (ms) => waits.push(ms),
    ...over,
  };
};

test("a load that fails twice is asked again, waiting longer each time", async () => {
  const attempt = flaky(2);
  const o = options();
  assert.equal(await withRetries(attempt, o), "ok");
  assert.equal(attempt.calls, 3);
  assert.deepEqual(o.waits, [10, 20]);
});

test("after the last delay the error goes to the caller", async () => {
  const attempt = flaky(10);
  await assert.rejects(withRetries(attempt, options()), /down/);
  assert.equal(attempt.calls, 4);
});

test("an error not worth another try is not asked again", async () => {
  const attempt = flaky(10, Object.assign(new Error("missing"), { status: 404 }));
  const o = options({ retryable: (e) => e.status !== 404 });
  await assert.rejects(withRetries(attempt, o), /missing/);
  assert.equal(attempt.calls, 1);
  assert.deepEqual(o.waits, []);
});
