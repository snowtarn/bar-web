import assert from "node:assert/strict";
import { test } from "node:test";
import { PlaybackWatch } from "./playback-watch.mjs";

const PLAYING = {
  state: "playing",
  holding: false,
  visible: true,
  paused: false,
  speed: 1,
  throughputMbit: 20,
  needMbit: 2,
};

// A watch already past its first picture at time 0, and the events it emitted.
function setup({ position = 42 } = {}) {
  const events = [];
  const watch = new PlaybackWatch(
    (e) => events.push(e),
    () => position,
  );
  watch.picture(0);
  watch.update(PLAYING, 0);
  const at = (now, change = {}) => watch.update({ ...PLAYING, ...change }, now);
  return { watch, events, at };
}

test("time playing, visible and not held counts as watched", () => {
  const { watch, at } = setup();
  at(10_000, { paused: true });
  at(20_000, { paused: false });
  at(25_000, { visible: false });
  at(40_000, { visible: true });
  assert.equal(watch.takeWatched(41_000), 16);
  assert.equal(watch.takeWatched(41_000), 0);
});

test("the remainder below a tenth is kept for the next", () => {
  const { watch } = setup();
  assert.equal(watch.takeWatched(1_250), 1.2);
  assert.equal(watch.takeWatched(1_300), 0.1);
});

test("nothing counts before the first picture", () => {
  const watch = new PlaybackWatch(
    () => {},
    () => 0,
  );
  watch.update(PLAYING, 0);
  watch.update(PLAYING, 5_000);
  assert.equal(watch.takeWatched(5_000), 0);
});

test("a hold after a seek is the seek's wait, not a stall (the seek tells it)", () => {
  const { events, at } = setup();
  at(1_000, { state: "starting", holding: true });
  at(1_800);
  assert.deepEqual(events, []);
});

test("a hold while playing is a stall with its cause", () => {
  const { events, at } = setup();
  at(1_000, { state: "buffering", holding: true });
  at(2_000, { state: "retrying", holding: true });
  at(4_500);
  assert.deepEqual(events, [{ name: "stall", kind: "retrying", ms: 3500, position: 42 }]);
});

test("a hold the viewer did not see is not counted", () => {
  const { events, at } = setup();
  at(1_000, { state: "buffering", holding: true });
  at(2_000, { state: "buffering", holding: true, visible: false });
  at(3_000);
  assert.deepEqual(events, []);
});

test("the load before the first picture is not a stall", () => {
  const events = [];
  const watch = new PlaybackWatch(
    (e) => events.push(e),
    () => 0,
  );
  watch.update({ ...PLAYING, state: "starting", holding: true }, 0);
  watch.picture(900);
  watch.update(PLAYING, 1_000);
  assert.deepEqual(events, []);
});

test("a change of speed and a link too slow are said once", () => {
  const { events, at } = setup();
  at(1_000, { speed: 4 });
  at(2_000, { speed: 4, state: "too-slow", throughputMbit: 3.04, needMbit: 8.01 });
  at(3_000, { speed: 4, state: "too-slow" });
  assert.deepEqual(events, [
    { name: "speed", speed: 4 },
    { name: "slow_link", mbit: 3, need_mbit: 8, position: 42 },
  ]);
});

test("pausing and playing again are events; the speed's own change stays one", () => {
  const { events, at } = setup();
  at(1_000, { paused: true });
  at(2_000, { paused: false });
  assert.deepEqual(events, [{ name: "pause" }, { name: "play" }]);
});

test("a replay that opens paused does not say pause", () => {
  const events = [];
  const watch = new PlaybackWatch(
    (e) => events.push(e),
    () => 0,
  );
  watch.update({ ...PLAYING, paused: true }, 0);
  watch.picture(1);
  watch.update({ ...PLAYING, paused: true }, 2);
  assert.deepEqual(events, []);
});

test("ten seconds played make one view, however they are spread", () => {
  const { events, at } = setup();
  at(6_000);
  at(7_000, { paused: true });
  at(20_000, { paused: false });
  at(22_999);
  assert.deepEqual(events, [{ name: "pause" }, { name: "play" }]);
  at(23_000);
  at(60_000);
  assert.deepEqual(
    events.filter((e) => e.name === "view"),
    [{ name: "view" }],
  );
});

test("time taken for the heartbeat's reading still counts toward the view", () => {
  const { watch, events, at } = setup();
  at(5_000);
  watch.takeWatched(5_000);
  at(10_000);
  assert.deepEqual(events, [{ name: "view" }]);
});

// A watch whose play head the test moves: `head.at` is the position now.
function videoSetup() {
  const head = { at: 100 };
  const watch = new PlaybackWatch(
    () => {},
    () => head.at,
  );
  watch.picture(0);
  watch.update(PLAYING, 0);
  const at = (now, position, change = {}) => {
    head.at = position;
    watch.update({ ...PLAYING, ...change }, now);
  };
  return { watch, at };
}

test("video played at 1x is the wall-clock time", () => {
  const { watch, at } = videoSetup();
  at(10_000, 110);
  assert.equal(watch.takeVideo(10_000), 10);
  assert.equal(watch.videoSeconds(10_000), 10);
});

test("video played at 4x is four times the wall-clock time", () => {
  const { watch, at } = videoSetup();
  at(0, 100, { speed: 4 });
  at(10_000, 140, { speed: 4 });
  assert.equal(watch.takeVideo(10_000), 40);
  assert.equal(watch.takeWatched(10_000), 10);
});

test("a seek is not counted as video", () => {
  const { watch, at } = videoSetup();
  at(10_000, 110);
  at(10_000, 900, { state: "starting", holding: true }); // the jump
  at(11_000, 900);
  at(21_000, 910);
  assert.equal(watch.takeVideo(21_000), 20);
});

test("a seek backwards is not counted as negative video", () => {
  const { watch, at } = videoSetup();
  at(10_000, 110);
  at(12_000, 20, { state: "starting", holding: true });
  assert.equal(watch.takeVideo(12_000), 12);
});

test("video paused is not counted", () => {
  const { watch, at } = videoSetup();
  at(10_000, 110, { paused: true });
  at(30_000, 110, { paused: false });
  at(40_000, 120);
  assert.equal(watch.takeVideo(40_000), 20);
});

test("video while the page is hidden is not counted", () => {
  const { watch, at } = videoSetup();
  at(10_000, 110, { visible: false });
  at(30_000, 130, { visible: true });
  at(40_000, 140);
  assert.equal(watch.takeVideo(40_000), 20);
});
