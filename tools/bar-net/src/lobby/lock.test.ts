import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { holdLock } from "./lock.ts";

const lockFile = () => join(mkdtempSync(join(tmpdir(), "bar-net-lock-")), "lock");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a second holder gets the lock only after the first releases it", async () => {
  const file = lockFile();
  const first = await holdLock(file);
  let secondHeld = false;
  const second = holdLock(file).then((lock) => {
    secondHeld = true;
    return lock;
  });
  await sleep(500);
  assert.equal(secondHeld, false);
  await first.release();
  await (await second).release();
  assert.equal(secondHeld, true);
});

test("the wait callback runs while the lock is taken", async () => {
  const file = lockFile();
  const first = await holdLock(file);
  let waits = 0;
  const second = holdLock(file, async () => {
    waits += 1;
    if (waits === 3) await first.release();
    await sleep(50);
  });
  await (await second).release();
  assert.ok(waits >= 3);
});
