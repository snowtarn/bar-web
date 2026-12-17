import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { releaseLock, takeLock } from "./lock.ts";
import { tempDir } from "./testing.ts";

test("a lock is held once, and free again once released", () => {
  const lock = join(tempDir(), "lock");
  assert.ok(takeLock(lock));
  assert.ok(!takeLock(lock));
  releaseLock(lock);
  assert.ok(!existsSync(lock));
  assert.ok(takeLock(lock));
});

test("a lock left by a process that is gone is taken over", () => {
  const lock = join(tempDir(), "lock");
  writeFileSync(lock, "999999999 1\n");
  assert.ok(takeLock(lock));
});
