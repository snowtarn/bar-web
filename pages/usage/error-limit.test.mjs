import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DETAILED_PER_MINUTE,
  DETAILED_PER_SESSION,
  ErrorLimit,
  MAX_REPEAT_EVENTS,
} from "./error-limit.mjs";

// Admits `count` distinct errors, `every` seconds apart; how many went out in full.
function admitted(limit, count, every = 60, from = 0) {
  let n = 0;
  for (let i = 0; i < count; i++) if (limit.admit(`s${from + i}`, "error", (from + i) * every)) n++;
  return n;
}

test("a repeat is counted, not sent again; its count goes with the next batch once", () => {
  const limit = new ErrorLimit();
  assert.equal(limit.admit("aa", "error", 1), true);
  assert.equal(limit.admit("aa", "error", 2), false);
  assert.equal(limit.admit("aa", "error", 5), false);
  assert.deepEqual(limit.repeats(), [
    { name: "error_repeat", sig: "aa", kind: "error", count: 2, first: 1, last: 5 },
  ]);
  assert.deepEqual(limit.repeats(), []);
});

test("an error thrown every frame for a minute is one detailed error and one count", () => {
  const limit = new ErrorLimit();
  let detailed = 0;
  for (let frame = 0; frame < 3600; frame++)
    if (limit.admit("loop", "error", frame / 60)) detailed++;
  assert.equal(detailed, 1);
  const [repeat] = limit.repeats();
  assert.equal(repeat.count, 3599);
});

test("at most a few distinct errors a minute go out in full; the rest are counted", () => {
  const limit = new ErrorLimit();
  assert.equal(admitted(limit, 10, 1), DETAILED_PER_MINUTE);
  assert.equal(limit.repeats().length, 10 - DETAILED_PER_MINUTE);
});

test("at most ten distinct errors a page load go out in full", () => {
  const limit = new ErrorLimit();
  assert.equal(admitted(limit, 40), DETAILED_PER_SESSION);
});

test("many counted signatures are summed past the cap of repeat events", () => {
  const limit = new ErrorLimit();
  admitted(limit, DETAILED_PER_SESSION);
  admitted(limit, 30, 60, 100);
  const events = limit.repeats();
  assert.equal(events.length, MAX_REPEAT_EVENTS);
  const other = events.at(-1);
  assert.equal(other.sig, "other");
  assert.equal(other.count, 30 - (MAX_REPEAT_EVENTS - 1));
});

test("an error counted past the minute's cap goes in full at its first repeat after the minute", () => {
  const limit = new ErrorLimit();
  admitted(limit, DETAILED_PER_MINUTE, 1);
  assert.equal(limit.admit("late", "error", 10), false);
  assert.equal(limit.admit("late", "error", 61), true);
  assert.equal(limit.admit("late", "error", 62), false);
  const late = limit.repeats().find((e) => e.sig === "late");
  assert.deepEqual([late.count, late.first, late.last], [2, 10, 62]);
});
