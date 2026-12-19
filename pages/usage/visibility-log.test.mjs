import assert from "node:assert/strict";
import test from "node:test";
import { VisibilityLog } from "./visibility-log.mjs";

test("a stall says whether the page was hidden when it began and how often that changed", () => {
  const log = new VisibilityLog(false);
  log.note(true, 100);
  log.note(false, 300);
  assert.deepEqual(log.during(0, 50), { hidden: false, shifts: 0 });
  assert.deepEqual(log.during(50, 400), { hidden: false, shifts: 2 });
  assert.deepEqual(log.during(150, 250), { hidden: true, shifts: 0 });
});

test("telling the same visibility again is no change", () => {
  const log = new VisibilityLog(true);
  log.note(true, 100);
  assert.deepEqual(log.during(0, 200), { hidden: true, shifts: 0 });
});

test("only the latest changes are kept", () => {
  const log = new VisibilityLog(false);
  for (let i = 1; i <= 200; i++) log.note(i % 2 === 1, i);
  assert.equal(log.changes.length, 64);
  assert.deepEqual(log.during(199.5, 200), { hidden: true, shifts: 1 });
});
