import assert from "node:assert/strict";
import { test } from "node:test";
import { GPU_LOST } from "./game-failure.mjs";
import { graphicsLost } from "./graphics-lost.mjs";

const LOST = { reason: "unknown", message: "the driver went away" };

// A game whose graphics device is lost: how it ended, and how often its engine was stopped.
async function lose(run) {
  let stops = 0;
  const lost = graphicsLost(run, () => stops++);
  run.onGpuLost(LOST);
  const end = await Promise.race([lost, Promise.resolve("goes on")]);
  return { end, stops };
}

test("a lost graphics device ends the game and stops its engine", async (t) => {
  t.mock.method(console, "warn", () => {});
  const run = {};
  assert.deepEqual(await lose(run), { end: { error: GPU_LOST }, stops: 1 });
  assert.equal(run.finished, true);
});

test("a game that is over or being left keeps its own end", async (t) => {
  t.mock.method(console, "warn", () => {});
  assert.deepEqual(await lose({ finished: true }), { end: "goes on", stops: 0 });
  assert.deepEqual(await lose({ leaving: true }), { end: "goes on", stops: 0 });
});
