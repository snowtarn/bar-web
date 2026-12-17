import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  atTarget,
  EngineTransport,
  FIRST_LATENCY_S,
  nextLatency,
  SEEK_SPEED,
  seekSpeed,
  seekText,
} from "./engine-transport.mjs";

// The renderer as the transport sees it: the engine's playback status and the frame drawn.
function fakeViewer(frame = 300) {
  return {
    playback: { frame, wantedSpeed: 1, speedFactor: 1, paused: false, requestSequence: 0 },
    units: { frame },
    framesDrawn: 0,
    playbackWritten: 0,
    asked: [],
    setPlayback(p) {
      this.asked.push(p);
      this.playbackWritten += 2;
    },
  };
}

const made = [];

function transport(viewer, backward = [], now = () => 0, ends = false, readOnly = false) {
  const t = new EngineTransport(viewer, {
    lastFrame: () => 9000,
    onBackward: (f) => backward.push(f),
    ends,
    readOnly,
    now,
  });
  made.push(t);
  return t;
}

afterEach(() => {
  for (const t of made.splice(0)) clearInterval(t.timer);
});

test("seeking forward runs fast, then returns to the speed and pause before", async () => {
  const v = fakeViewer();
  v.playback.paused = true;
  v.playback.wantedSpeed = 2;
  const t = transport(v);
  await t.seek(900);
  assert.deepEqual(v.asked, [{ speed: seekSpeed(600, 30, FIRST_LATENCY_S), paused: false }]);
  assert.equal(t.paused(), true);
  assert.equal(t.speed(), 2);
  v.playback.frame = 905;
  v.framesDrawn = 12;
  t.tick();
  assert.equal(t.seeking, null);
  assert.deepEqual(v.asked.at(-1), { speed: 2, paused: true });
  assert.deepEqual(t.seeks, [
    {
      how: "reached",
      from: 300,
      target: 900,
      reachedAt: 905,
      shownAt: 300,
      ms: 0,
      framesDrawn: 12,
    },
  ]);
});

test("a far target is sought at the top speed", async () => {
  const v = fakeViewer(0);
  await transport(v).seek(20000);
  assert.deepEqual(v.asked, [{ speed: SEEK_SPEED, paused: false }]);
});

test("the speed falls as the target nears, and never rises again", async () => {
  let ms = 0;
  const v = fakeViewer(0);
  const t = transport(v, [], () => ms);
  await t.seek(3000);
  for (const frame of [1500, 2500, 2900, 2960, 2990]) {
    ms += 250; // the engine publishes a frame every 0.25 s: the latency stays as it was
    v.playback.frame = frame;
    t.tick();
  }
  const speeds = v.asked.map((a) => a.speed);
  assert.deepEqual(
    speeds,
    [...speeds].sort((a, b) => b - a),
  );
  assert.equal(speeds.at(-1), 0.5);
  assert.equal(t.seeking.target, 3000);
});

test("a farther target replaces the running one and may raise the speed again", async () => {
  const v = fakeViewer(0);
  const t = transport(v);
  await t.seek(300);
  await t.seek(100000);
  t.tick();
  assert.equal(v.asked.at(-1).speed, SEEK_SPEED);
});

test("a newer target replaces the running one", async () => {
  const v = fakeViewer();
  const t = transport(v);
  await t.seek(900);
  await t.seek(600);
  v.playback.frame = 610;
  t.tick();
  assert.equal(t.seeks[0].target, 600);
  assert.equal(v.asked.length, 2);
});

test("going back is left to the page, which asks before restarting", async () => {
  const v = fakeViewer(3000);
  const backward = [];
  const t = transport(v, backward);
  await t.seek(100);
  assert.deepEqual(backward, [100]);
  assert.equal(t.seeking, null);
  assert.deepEqual(v.asked, []);
});

test("a target within a second behind the engine is no seek at all", async () => {
  const v = fakeViewer(3000);
  const backward = [];
  const t = transport(v, backward);
  await t.seek(2990);
  assert.deepEqual([backward, v.asked, t.seeking], [[], [], null]);
});

test("pausing while seeking stops the seek where it is", async () => {
  const v = fakeViewer();
  const t = transport(v);
  await t.seek(900);
  v.playback.frame = 500;
  t.setPlayback(4, true);
  assert.deepEqual(v.asked.at(-1), { speed: 4, paused: true });
  assert.equal(t.seeks[0].how, "paused");
});

test("a pause asked for just before a seek is kept, though the engine has not applied it yet", async () => {
  const v = fakeViewer();
  const t = transport(v);
  t.setPlayback(1, true);
  await t.seek(900);
  assert.equal(t.paused(), true);
  v.playback.frame = 900;
  t.tick();
  assert.deepEqual(v.asked.at(-1), { speed: 1, paused: true });
});

test("a pause asked for elsewhere since is not overruled", async () => {
  const v = fakeViewer();
  const t = transport(v);
  t.setPlayback(1, true);
  v.setPlayback({ speed: 1, paused: false });
  await t.seek(900);
  assert.equal(t.paused(), false);
});

test("the replay's end is the larger of the known last frame and the engine's frame", () => {
  const v = fakeViewer(9500);
  assert.equal(transport(v).last, 9500);
});

// A recorded replay's transport, its engine at `frame` (the last is 9000).
const recorded = (frame) => transport(fakeViewer(frame), [], () => 0, true);

test("a recorded replay ends on its last frame, though the engine simulates on", () => {
  const t = recorded(9500);
  assert.equal(t.last, 9000);
  assert.equal(t.frame(), 9000);
});

test("a recorded replay is paused once the engine reaches its end", () => {
  const t = recorded(9001);
  t.holdEnd();
  assert.deepEqual(t.viewer.asked, [{ speed: 1, paused: true }]);
  t.holdEnd();
  assert.equal(t.viewer.asked.length, 1);
});

test("a recorded replay plays on before its end", () => {
  const t = recorded(8999);
  t.holdEnd();
  assert.deepEqual(t.viewer.asked, []);
});

test("a recorded replay at its end stays paused when play is pressed", () => {
  const t = recorded(9000);
  t.setPlayback(2, false);
  assert.deepEqual(t.viewer.asked, [{ speed: 2, paused: true }]);
});

test("the speed is the highest whose frames in the engine's latency do not pass the target", () => {
  assert.equal(seekSpeed(100000, 30, 0.25), SEEK_SPEED);
  assert.equal(seekSpeed(120, 30, 0.25), 8); // 2 x (8 x 30 frames/s x 0.25 s) = 120
  assert.equal(seekSpeed(119, 30, 0.25), 2);
  assert.equal(seekSpeed(0, 30, 0.25), 0.5);
  assert.equal(seekSpeed(120, 30, 0.5), 2); // a slower engine: a lower speed
});

test("the seek ends when the slowest speed would carry the engine past the target", () => {
  assert.equal(atTarget(4, 30, 0.25), false); // 0.5 x 30 x 0.25 = 3.75
  assert.equal(atTarget(3, 30, 0.25), true);
  assert.equal(atTarget(-2, 30, 0.25), true);
});

test("the latency rises at once to what is measured and falls slowly", () => {
  assert.equal(nextLatency(0.25, 0.5), 0.5);
  assert.equal(nextLatency(0.5, 0.1), 0.3);
  assert.equal(nextLatency(0.06, 0.01), 0.05);
});

test("the engine's answer to the seek's request sets the latency used from then on", async () => {
  let ms = 0;
  const v = fakeViewer(0);
  const t = transport(v, [], () => ms);
  await t.seek(9000);
  ms = 600;
  v.playback.requestSequence = v.playbackWritten;
  t.tick();
  assert.equal(t.latency, 0.6);
});

test("the seek's progress is shown in words", () => {
  const seek = { from: 0, target: 1800 };
  assert.equal(seekText(seek, 900, 19.53), "simulating to 1:00: 50 % (×19.5)");
  assert.equal(seekText(null, 900, 1), "");
});

test("a battle watched live is read-only: no pause, speed or seek reaches the engine", async () => {
  const viewer = fakeViewer(300);
  const backward = [];
  const live = transport(viewer, backward, () => 0, false, true);
  live.setPlayback(4, true);
  await live.seek(3000);
  await live.seek(0);
  assert.deepEqual(viewer.asked, []);
  assert.deepEqual(backward, []);
  assert.equal(live.seeking, null);
});
