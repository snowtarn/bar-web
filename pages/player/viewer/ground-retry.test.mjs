import assert from "node:assert/strict";
import { test } from "node:test";
import { failedGround, retryWhileFailing } from "./ground-retry.mjs";

const OFFLINE = failedGround(new TypeError("Failed to fetch"));
const NOT_THERE = failedGround(new Error("maps/x.smt: HTTP 404"));
const LOADED = { gpuBytes: 1 };

// A ground whose tries give `results` in turn (the last one for good), its first load included.
function retried(results, { delaysMs = [10] } = {}) {
  const run = { tries: 0, waits: [], target: new EventTarget() };
  run.done = retryWhileFailing(
    () => results[Math.min(run.tries, results.length - 1)],
    async () => run.tries++,
    { delaysMs, wait: async (ms) => run.waits.push(ms), target: run.target },
  );
  return run;
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

async function goOnline(run) {
  await settled();
  run.target.dispatchEvent(new Event("online"));
  await settled();
}

test("a failed ground is tried again after each wait until it loads", async () => {
  const run = retried([OFFLINE, OFFLINE, LOADED], { delaysMs: [10, 60, 300] });
  await run.done;
  assert.deepEqual([run.tries, run.waits], [2, [10, 60]]);
});

test("a ground that loaded is not tried again", async () => {
  const run = retried([LOADED]);
  await run.done;
  assert.equal(run.tries, 0);
});

test("without a connection, one more try when the browser is online again", async () => {
  const run = retried([OFFLINE]);
  await goOnline(run);
  await goOnline(run);
  assert.equal(run.tries, 2); // the timed one, then one
});

test("a file that is not there is not asked for when the browser is online again", async () => {
  const run = retried([NOT_THERE]);
  await goOnline(run);
  assert.equal(run.tries, 1);
});

test("only a fetch with no answer counts as want of a connection", () => {
  assert.deepEqual([OFFLINE.noConnection, NOT_THERE.noConnection], [true, false]);
});
