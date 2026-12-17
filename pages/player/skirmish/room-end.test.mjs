import assert from "node:assert/strict";
import { test } from "node:test";
import { hostEnded } from "./room-end.mjs";

// The room's states one tick each, and whether the watch has ended after the ticks.
async function endsAfter(states) {
  let tick = null;
  let stopped = false;
  let room;
  let ended = false;
  hostEnded(() => room, {
    every: (fn) => {
      tick = fn;
      return 1;
    },
    stop: () => {
      stopped = true;
    },
  }).then(() => {
    ended = true;
  });
  for (room of states) tick();
  await Promise.resolve();
  return { ended, stopped };
}

test("the host's game over ends the friend's", async () => {
  const states = [{ running: true }, { running: true }, { running: false }];
  assert.deepEqual(await endsAfter(states), { ended: true, stopped: true });
});

test("a room not yet seen running, or not answering, ends nothing", async () => {
  assert.deepEqual(await endsAfter([{ running: false }, undefined]), {
    ended: false,
    stopped: false,
  });
  assert.equal((await endsAfter([{ running: true }, undefined])).ended, false);
});
