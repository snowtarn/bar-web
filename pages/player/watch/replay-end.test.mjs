import assert from "node:assert/strict";
import { test } from "node:test";
import { atEnd, endWays, pauseAtEnd, playThisMap } from "./replay-end.mjs";

const PLAY = "https://bar.example/play";

test("Play this map leads to Play with the replay's map, when Play has it", () => {
  assert.equal(playThisMap(PLAY, "Hooked_1.1.1"), `${PLAY}?map=hooked`);
  assert.equal(playThisMap(PLAY, "some_map_play_has_not"), null);
  assert.equal(playThisMap(null, "hooked_1.1.1"), null);
});

test("the end is the replay's last frame", () => {
  const at = (frame) => ({ frame: () => frame, last: 900 });
  assert.equal(atEnd(at(899)), false);
  assert.equal(atEnd(at(900)), true);
});

test("Watch again comes first; the list and Play only where there are such pages", () => {
  const again = () => {};
  const labels = (pages) => endWays({ again, ...pages }).map((w) => w.label);
  assert.deepEqual(labels({ home: "/replays", play: `${PLAY}?map=hooked` }), [
    "Watch again",
    "All replays",
    "Play this map",
  ]);
  assert.deepEqual(labels({ home: null, play: null }), ["Watch again"]);
});

test("the end pauses playback at its speed, once", () => {
  const calls = [];
  let paused = false;
  const transport = {
    paused: () => paused,
    speed: () => 4,
    setPlayback: (speed, pause) => {
      calls.push([speed, pause]);
      paused = pause;
    },
  };
  pauseAtEnd(transport);
  pauseAtEnd(transport);
  assert.deepEqual(calls, [[4, true]]);
});
