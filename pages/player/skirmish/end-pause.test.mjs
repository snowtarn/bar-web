import assert from "node:assert/strict";
import { test } from "node:test";
import { pauseAtEnd } from "./end-pause.mjs";

function pausesOf(run) {
  const asked = [];
  pauseAtEnd({ ...run, viewer: { setPlayback: (playback) => asked.push(playback) } });
  return asked;
}

test("our own game is paused once it has ended", () => {
  assert.deepEqual(pausesOf({ net: null }), [{ speed: 0, paused: true }]);
});

test("a game with other people is left alone", () => {
  assert.deepEqual(pausesOf({ net: {} }), []);
  assert.deepEqual(pausesOf({ net: null, backToRoom: () => {} }), []);
});
