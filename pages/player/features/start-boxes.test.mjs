import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as settled } from "node:timers/promises";
import { startBoxes } from "./start-boxes.mjs";

const BOX = { allyTeam: 0, xmin: 0, zmin: 0, xmax: 10, zmax: 10, color: [1, 0, 0] };

test("an answer that comes after the game started does not bring the boxes back", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const viewer = { playback: { frame: 0 }, sight: { allyTeam: -1 } };
  const answers = [];
  const shown = new Map();
  const part = startBoxes.create({
    viewer,
    shapes: { set: (name, items) => shown.set(name, items), clear: (name) => shown.delete(name) },
    query: () => new Promise((resolve) => answers.push(resolve)),
  });
  answers[0]({ boxes: [BOX] });
  await settled();
  assert.ok(shown.has("start-boxes"));

  t.mock.timers.tick(250); // asks again
  viewer.playback.frame = 1;
  t.mock.timers.tick(250); // the game has started
  answers[1]({ boxes: [BOX] });
  await settled();
  assert.equal(shown.size, 0);
  part.stop();
});

test("once the game has started no one is placing a start", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const viewer = { playback: { frame: 0 }, sight: { allyTeam: -1 } };
  const part = startBoxes.create({
    viewer,
    shapes: { set: () => {}, clear: () => {} },
    query: async () => ({ boxes: [BOX], placing: true }),
  });
  await settled();
  assert.equal(part.report().placing, true);
  viewer.playback.frame = 1;
  t.mock.timers.tick(250);
  assert.equal(part.report().placing, false);
  part.stop();
});

test("a replay shows the boxes over its first frames", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const viewer = { playback: { frame: 1 }, sight: { allyTeam: -1 } };
  const shown = new Map();
  const part = startBoxes.create({
    viewer,
    shapes: { set: (name, items) => shown.set(name, items), clear: (name) => shown.delete(name) },
    query: async () => ({ boxes: [BOX] }),
    openingFrames: 300,
  });
  await settled();
  assert.ok(shown.has("start-boxes"));
  viewer.playback.frame = 301;
  t.mock.timers.tick(250);
  assert.equal(shown.size, 0);
  part.stop();
});
