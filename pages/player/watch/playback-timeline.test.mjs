import assert from "node:assert/strict";
import { test } from "node:test";
import { PlaybackTimeline } from "./playback-timeline.mjs";

// Feeds the timeline one look per entry: [ms, frame] while playing.
function played(looks, { lastFrame = 1000 } = {}) {
  const timeline = new PlaybackTimeline({ lastFrame });
  for (const [now, frame, playing = true] of looks) timeline.look(now, frame, playing);
  return timeline;
}

test("a play head that keeps moving has no stall", () => {
  const t = played([
    [0, 1],
    [100, 4],
    [200, 7],
    [300, 10],
  ]);
  assert.deepEqual(t.finish(300).stalls, []);
});

test("no new frame for longer than 250 ms is a stall, from the last move to the next", () => {
  const t = played([
    [0, 1],
    [100, 4],
    [400, 4],
    [700, 5],
  ]);
  assert.deepEqual(t.finish(700).stalls, [{ start: 100, end: 700, frame: 4, resumedAt: 5 }]);
});

test("a gap of 250 ms or less is not a stall", () => {
  const t = played([
    [0, 1],
    [250, 1],
    [260, 2],
  ]);
  assert.deepEqual(t.finish(260).stalls, []);
});

test("paused by the viewer is not a stall", () => {
  const t = played([
    [0, 1],
    [500, 1, false],
    [1000, 1, false],
  ]);
  assert.deepEqual(t.finish(1000).stalls, []);
});

test("standing at the last frame is not a stall", () => {
  const t = played(
    [
      [0, 9],
      [100, 10],
      [900, 10],
    ],
    { lastFrame: 10 },
  );
  assert.deepEqual(t.finish(900).stalls, []);
});

test("a stall still going on at the end counts up to then", () => {
  const t = played([
    [0, 1],
    [600, 1],
  ]);
  assert.deepEqual(t.finish(800).stalls, [{ start: 0, end: 800, frame: 1, resumedAt: 1 }]);
});

test("samples are kept at most every 250 ms", () => {
  const t = new PlaybackTimeline({ lastFrame: 10 });
  for (const now of [0, 100, 260, 400, 520]) t.sample(now, { ahead: now });
  assert.deepEqual(
    t.finish(520).samples.map((s) => s.t),
    [0, 260, 520],
  );
});
