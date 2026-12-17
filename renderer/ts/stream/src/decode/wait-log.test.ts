import assert from "node:assert/strict";
import { test } from "node:test";
import { WaitLog } from "./wait-log.ts";

// A log on a clock the test moves by hand.
function logAt() {
  const clock = { now: 1000 };
  return { clock, log: new WaitLog(() => clock.now) };
}

test("a long wait is noted with its kind, file and times", async () => {
  const { clock, log } = logAt();
  const done = log.around("chunk", "chunks/000001.bin.br", Promise.resolve(7));
  clock.now = 1300;
  assert.equal(await done, 7);
  assert.deepEqual(log.take(), [
    { kind: "chunk", file: "chunks/000001.bin.br", start: 1000, end: 1300 },
  ]);
});

test("a short wait is not noted", async () => {
  const { clock, log } = logAt();
  const done = log.around("view", "v", Promise.resolve());
  clock.now = 1005;
  await done;
  assert.deepEqual(log.take(), []);
});

test("a wait that fails is noted too", async () => {
  const { clock, log } = logAt();
  const done = log.around("details", "d", Promise.reject(new Error("gone")));
  clock.now = 2000;
  await assert.rejects(done);
  assert.equal(log.take().length, 1);
});

test("take empties the log", () => {
  const { log } = logAt();
  log.note("decode", "", 0, 100);
  assert.equal(log.take().length, 1);
  assert.deepEqual(log.take(), []);
});
