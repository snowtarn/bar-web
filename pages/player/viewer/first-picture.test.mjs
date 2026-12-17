import assert from "node:assert/strict";
import { test } from "node:test";
import { markFirstPicture } from "./first-picture.mjs";

test("the first picture is marked once a frame of the running game is drawn", () => {
  const viewer = { framesDrawn: 3, units: { frame: 0 } };
  const phases = [];
  const pending = [];
  markFirstPicture(phases, viewer, { now: () => 1234.4, later: (fn) => pending.push(fn) });
  assert.deepEqual(phases, []); // drawn, but the game has not started
  viewer.units.frame = 1;
  pending.pop()();
  assert.deepEqual(phases, [{ phase: "first-picture", atMs: 1234 }]);
  assert.equal(pending.length, 0);
});

test("the picture's time is told to onPicture", () => {
  const told = [];
  const viewer = { framesDrawn: 1, units: { frame: 5 } };
  markFirstPicture([], viewer, { now: () => 800.6, onPicture: (ms) => told.push(ms) });
  assert.deepEqual(told, [801]);
});
