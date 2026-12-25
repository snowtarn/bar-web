import assert from "node:assert/strict";
import { test } from "node:test";
import { patiently, untilOnline } from "./patient-read.mjs";

const failure = (fields) => Object.assign(new Error("no file"), fields);

// patiently() over reads that fail with `errors` before one succeeds, and its waits.
async function readAfter(errors) {
  const waits = [];
  const read = async () => {
    if (errors.length > 0) throw errors.shift();
    return "file";
  };
  const got = await patiently(read, async (ms) => waits.push(ms)).catch((error) => error);
  return { got, waits };
}

test("a read that failed is tried again, each time after a longer wait", async () => {
  const { got, waits } = await readAfter([failure(), failure()]);
  assert.equal(got, "file");
  assert.deepEqual(waits, [1000, 4000]);
});

test("after the last try the failure is told", async () => {
  const last = failure();
  const { got, waits } = await readAfter([failure(), failure(), failure(), last]);
  assert.equal(got, last);
  assert.deepEqual(waits, [1000, 4000, 15_000]);
});

test("a file the host does not have is not asked for again", async () => {
  const { got, waits } = await readAfter([failure({ missing: true })]);
  assert.equal(got.missing, true);
  assert.deepEqual(waits, []);
});

test("an offline browser is waited for", async () => {
  const browser = Object.assign(new EventTarget(), { navigator: { onLine: false } });
  let back = false;
  const online = untilOnline(browser).then(() => (back = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(back, false);
  browser.dispatchEvent(new Event("online"));
  await online;
  assert.equal(back, true);
});
