import assert from "node:assert/strict";
import { test } from "node:test";
import { LoadBudget } from "./load-budget.ts";

const MB = 1 << 20;

// How many frames a `ready()` taken now waits, with `frame()` called by hand.
async function framesToWait(budget: LoadBudget): Promise<number> {
  let released = false;
  budget.ready().then(() => {
    released = true;
  });
  let frames = 0;
  for (await Promise.resolve(); !released && frames < 100; await Promise.resolve()) {
    budget.frame();
    frames++;
  }
  return released ? frames : -1;
}

test("files are taken until the frame's allowance is spent", async () => {
  const budget = new LoadBudget(MB);
  for (let i = 0; i < 3; i++) {
    await budget.ready(); // 0.4 MB each: the third finds 0.2 MB left, then none
    budget.spend(0.4 * MB);
  }
  assert.equal(await framesToWait(budget), 1);
});

test("a file larger than a frame's allowance is a debt several frames pay", async () => {
  const budget = new LoadBudget(MB);
  budget.spend(3.5 * MB);
  assert.equal(await framesToWait(budget), 3);
});

test("quiet frames save at most one frame's allowance", async () => {
  const budget = new LoadBudget(MB);
  for (let i = 0; i < 50; i++) budget.frame();
  budget.spend(2.5 * MB);
  assert.equal(await framesToWait(budget), 2);
});

test("without frames (a hidden page) loading goes on, slowly", async () => {
  const budget = new LoadBudget(MB);
  budget.spend(1.5 * MB);
  const started = Date.now();
  await budget.ready();
  assert.ok(Date.now() - started >= 200);
});
