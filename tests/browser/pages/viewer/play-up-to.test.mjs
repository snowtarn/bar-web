import assert from "node:assert/strict";
import { test } from "node:test";
import { playUpTo } from "./session.mjs";

// The viewer under test; each drawn frame moves its simulation on by its wanted speed.
let viewer;
globalThis.requestAnimationFrame = (callback) => {
  viewer.units.frame += viewer.playback.wantedSpeed;
  setImmediate(callback);
};
globalThis.cancelAnimationFrame = () => {};

// A viewer at simulation frame `frame` that answers a playback request at once and records
// the requests.
function fakeViewer(events, frame) {
  viewer = {
    playback: { wantedSpeed: 1, paused: false, requestSequence: 0 },
    playbackWritten: 0,
    units: { frame },
    setPlayback({ speed, paused }) {
      viewer.playbackWritten += 1;
      viewer.playback = { wantedSpeed: speed, paused, requestSequence: viewer.playbackWritten };
      events.push(`play x${speed} at ${viewer.units.frame}`);
    },
  };
  return viewer;
}

test("plays fast up to the frame, then at the speed before", async () => {
  const events = [];
  await playUpTo(fakeViewer(events, 0), 100, 20);
  assert.equal(events.length, 2);
  assert.equal(events[0], "play x20 at 0");
  assert.equal(events[1], "play x1 at 100");
});

test("without a speed, or past the frame, nothing is asked", async () => {
  const events = [];
  await playUpTo(fakeViewer(events, 0), 100, 0);
  await playUpTo(fakeViewer(events, 200), 100, 20);
  assert.deepEqual(events, []);
});
