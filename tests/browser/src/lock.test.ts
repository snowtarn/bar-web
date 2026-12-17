import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { acquireHostLock, acquireLock, HOST_LOCK_HELD_ENV } from "./lock.ts";
import { tempDir } from "./testing.ts";

function lockIsFree(path: string): boolean {
  return spawnSync("flock", ["--nonblock", path, "true"]).status === 0;
}

test("holds the lock until released", async () => {
  const path = join(tempDir(), "locks", "host-browser");
  const lock = await acquireLock(path);
  assert.equal(lockIsFree(path), false);
  lock.release();
  assert.equal(lockIsFree(path), true);
});

test("waits for a lock another holder has", async () => {
  const path = join(tempDir(), "lock");
  const first = await acquireLock(path);
  let waited = false;
  const second = acquireLock(path, () => {
    waited = true;
    first.release();
  });
  (await second).release();
  assert.equal(waited, true);
});

test("a caller that holds the host lock itself is not made to wait for it", async () => {
  const path = join(tempDir(), "host-browser");
  const outer = await acquireLock(path);
  const inner = await acquireHostLock(path, () => assert.fail("waited"), {
    [HOST_LOCK_HELD_ENV]: "1",
  });
  inner.release();
  assert.equal(lockIsFree(path), false); // still the outer holder's
  outer.release();
});

test("without that word the host lock is taken", async () => {
  const path = join(tempDir(), "host-browser");
  const lock = await acquireHostLock(path, () => {}, {});
  assert.equal(lockIsFree(path), false);
  lock.release();
});
