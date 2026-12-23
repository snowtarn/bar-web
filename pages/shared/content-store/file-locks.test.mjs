import assert from "node:assert/strict";
import { test } from "node:test";
import { BUSY, createLockManager } from "./file-locks.mjs";

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

// A lock manager's request, as withLock calls it: the callback gets null when it is not granted.
function run(manager, name, options, work = async () => "done") {
  return manager.request(name, options, (lock) => (lock ? work() : BUSY));
}

test("an exclusive lock waits for the one before it", async () => {
  const manager = createLockManager();
  const order = [];
  const first = run(manager, "a", {}, async () => {
    await pause();
    order.push("first");
  });
  const second = run(manager, "a", {}, async () => order.push("second"));
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first", "second"]);
});

test("ifAvailable gives up at once while another holds the lock", async () => {
  const manager = createLockManager();
  const holder = run(manager, "a", {}, () => pause(20));
  assert.equal(await run(manager, "a", { ifAvailable: true }), BUSY);
  await holder;
  assert.equal(await run(manager, "a", { ifAvailable: true }), "done");
});

test("shared locks go together, and keep an exclusive one out", async () => {
  const manager = createLockManager();
  const holders = [run(manager, "a", { mode: "shared" }, () => pause(20))];
  assert.equal(await run(manager, "a", { mode: "shared", ifAvailable: true }), "done");
  assert.equal(await run(manager, "a", { ifAvailable: true }), BUSY);
  await Promise.all(holders);
  assert.equal(await run(manager, "a", { ifAvailable: true }), "done");
});

test("different names do not wait for each other", async () => {
  const manager = createLockManager();
  const holder = run(manager, "a", {}, () => pause(20));
  assert.equal(await run(manager, "b", { ifAvailable: true }), "done");
  await holder;
});

test("a lock is released when its work throws", async () => {
  const manager = createLockManager();
  await assert.rejects(run(manager, "a", {}, async () => Promise.reject(new Error("x"))));
  assert.equal(await run(manager, "a", { ifAvailable: true }), "done");
});
