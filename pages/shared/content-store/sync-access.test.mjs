import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { openSyncAccess } from "./sync-access.mjs";

setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc");

// A file handle nobody else keeps, whose call answers when told to.
function pendingHandle() {
  const { promise, resolve } = Promise.withResolvers();
  const handle = { createSyncAccessHandle: () => promise };
  return { opened: openSyncAccess(handle), answer: resolve, handle: new WeakRef(handle) };
}

test("a file's handle is kept until its file is open, and no longer", async () => {
  const { opened, answer, handle } = pendingHandle();
  await sleep(1);
  collectGarbage();
  assert.ok(handle.deref(), "kept while the call is under way");
  answer("access");
  assert.equal(await opened, "access");
  await sleep(1);
  collectGarbage();
  assert.equal(handle.deref(), undefined);
});
