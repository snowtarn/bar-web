import assert from "node:assert/strict";
import { test } from "node:test";
import { framesWhilePaused } from "./session.mjs";

// The frames counted as paused when the engine runs these many in each second after the pause.
function countedOf(perSecond) {
  const viewer = { playback: { frame: 100 } };
  let at = 0;
  return framesWhilePaused(viewer, async () => {
    viewer.playback.frame += perSecond(at++);
  });
}

test("frames sent before the pause may still run, the pause holds after them", async () => {
  assert.equal(await countedOf((second) => [2, 1][second] ?? 0), 0);
});

test("a pause that does not hold is counted", async () => {
  assert.equal(await countedOf(() => 30), 30);
});
