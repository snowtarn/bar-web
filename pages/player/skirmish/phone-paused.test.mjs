import assert from "node:assert/strict";
import { test } from "node:test";
import { showsPaused } from "./phone-paused.mjs";

const viewer = (paused, frame) => ({ playback: { paused }, units: { frame } });

test("a paused game says so, a running one and one that has not begun do not", () => {
  assert.equal(showsPaused(viewer(true, 90)), true);
  assert.equal(showsPaused(viewer(false, 90)), false);
  assert.equal(showsPaused(viewer(true, 0)), false);
});
