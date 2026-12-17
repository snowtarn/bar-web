import assert from "node:assert/strict";
import { test } from "node:test";
import { endLoadScreen, loadOver } from "./load-end.mjs";

test("the end of the load removes its screen and the map's picture, and stops the loader", () => {
  const done = [];
  const run = {
    loadScreen: { remove: () => done.push("screen") },
    removeBackdrop: () => done.push("picture"),
    loadEnded: () => done.push("loader"),
  };
  endLoadScreen(run);
  assert.deepEqual(done, ["screen", "picture", "loader"]);
  assert.equal(run.loadScreen, null);
  assert.equal(run.removeBackdrop, null);
});

test("a page without a load screen or loader ends its load quietly", () => {
  assert.doesNotThrow(() => endLoadScreen({}));
});

const at = (frame) => ({ units: { frame } });

test("a replay's load is over at its first frame", () => {
  assert.equal(loadOver(at(0), false), false);
  assert.equal(loadOver(at(1), false), true);
});

test("a live game's load is over once its map is shown, while the players place", () => {
  assert.equal(loadOver(at(0), true), true);
});

test("nothing is over before the engine's interface", () => {
  assert.equal(loadOver(undefined, true), false);
});
