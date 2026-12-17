import assert from "node:assert/strict";
import { test } from "node:test";
import { frameEpoch, PlaybackClock } from "./playback-clock.ts";

const PLAYING = { speedFactor: 1, paused: false };
const PAUSED = { speedFactor: 0, paused: true };
const FRAME_MS = 1000 / 30;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not near ${b}`);

// A clock that read frames first..last, one every FRAME_MS at speed 1, the last at `now`.
function played(first: number, last: number, speedFactor = 1): PlaybackClock {
  const clock = new PlaybackClock();
  const status = { speedFactor, paused: false };
  clock.frameRead(first, 0, true);
  clock.setPlayback(status, 0);
  for (let f = first + 1; f <= last; f++) {
    const now = ((f - first) * FRAME_MS) / speedFactor;
    clock.setPlayback(status, now);
    clock.frameRead(f, now, false);
  }
  return clock;
}

const ARRIVED = 39 * FRAME_MS; // when frame 40 of played(1, 40) was read

test("the first frame of an epoch is drawn as it is, at any time", () => {
  const clock = new PlaybackClock();
  clock.frameRead(500, 0, true);
  clock.setPlayback(PLAYING, 0);
  assert.deepEqual([clock.at(0), clock.at(10_000)], [500, 500]);
  assert.equal(clock.alpha(10_000), 1);
});

test("while playing, the time drawn runs from the previous frame to the latest at the speed", () => {
  const clock = played(1, 40);
  near(clock.at(ARRIVED), 39);
  near(clock.alpha(ARRIVED), 0);
  near(clock.at(ARRIVED + FRAME_MS / 2), 39.5);
  near(clock.alpha(ARRIVED + FRAME_MS / 2), 0.5);
});

test("the time drawn waits at the latest frame for the next (a stall: no creep beyond)", () => {
  const clock = played(1, 40);
  assert.equal(clock.at(ARRIVED + 60_000), 40);
  assert.equal(clock.alpha(ARRIVED + 60_000), 1);
});

test("a frame that comes late goes on from where the time drawn waited: no jump", () => {
  const clock = played(1, 40);
  const late = ARRIVED + 5 * FRAME_MS;
  clock.frameRead(41, late, false);
  near(clock.at(late), 40);
  near(clock.at(late + FRAME_MS / 2), 40.5);
});

test("samples between frames at 60 Hz while playing at speed 1 are evenly spaced", () => {
  const clock = played(1, 10);
  const drawn: number[] = [];
  for (let tick = 0; tick < 8; tick++) {
    const now = 9 * FRAME_MS + (tick * FRAME_MS) / 2;
    if (tick % 2 === 0 && tick > 0) clock.frameRead(10 + tick / 2, now, false);
    drawn.push(clock.at(now));
  }
  for (const [i, d] of drawn.entries()) near(d, 9 + i / 2);
});

for (const speed of [0.25, 0.5, 2, 4, 16]) {
  test(`at speed ${speed} the time drawn runs at ${speed} times game time`, () => {
    const clock = played(1, 40, speed);
    const arrived = (39 * FRAME_MS) / speed;
    near(clock.at(arrived + (FRAME_MS / speed) * 0.25), 39.25);
  });
}

test("at speed 16 with frames read 8 apart, each is drawn from the one before", () => {
  const clock = new PlaybackClock();
  const fast = { speedFactor: 16, paused: false };
  clock.frameRead(0, 0, true);
  clock.setPlayback(fast, 0);
  for (let tick = 1; tick <= 4; tick++) {
    const now = tick * (1000 / 60);
    clock.setPlayback(fast, now);
    clock.frameRead(tick * 8, now, false);
    near(clock.at(now), (tick - 1) * 8);
    near(clock.at(now + 1000 / 120), (tick - 1) * 8 + 4);
  }
});

test("pause holds the time drawn where it is; resume goes on from there", () => {
  const clock = played(1, 40);
  const pausedAt = ARRIVED + FRAME_MS / 4;
  clock.setPlayback(PAUSED, pausedAt);
  near(clock.at(pausedAt + 60_000), 39.25);
  const resumed = pausedAt + 60_000;
  clock.setPlayback(PLAYING, resumed);
  near(clock.at(resumed), 39.25);
  near(clock.at(resumed + FRAME_MS / 4), 39.5);
});

test("a change of speed mid-interpolation goes on from the time drawn: no jump", () => {
  const clock = played(1, 40);
  const changed = ARRIVED + FRAME_MS / 4;
  clock.setPlayback({ speedFactor: 0.25, paused: false }, changed);
  near(clock.at(changed), 39.25);
  near(clock.at(changed + FRAME_MS), 39.5);
});

test("a new epoch is drawn as it is, while paused or playing, forwards or back", () => {
  for (const status of [PLAYING, PAUSED])
    for (const frame of [1840, 10, 40]) {
      const clock = played(1, 40);
      clock.setPlayback(status, ARRIVED);
      clock.frameRead(frame, ARRIVED, true);
      assert.deepEqual([clock.at(ARRIVED), clock.at(ARRIVED + 60_000)], [frame, frame]);
    }
});

test("after a new epoch while playing, playback interpolates again from there", () => {
  const clock = played(1, 40);
  clock.frameRead(340, ARRIVED, true);
  clock.frameRead(341, ARRIVED + FRAME_MS, false);
  near(clock.at(ARRIVED + FRAME_MS), 340);
  near(clock.alpha(ARRIVED + 1.5 * FRAME_MS), 0.5);
});

test("a frame not later than the latest inside an epoch is drawn as it is (a source's slip)", () => {
  const clock = played(1, 40);
  clock.frameRead(12, ARRIVED, false);
  assert.deepEqual([clock.at(ARRIVED), clock.at(ARRIVED + 1000)], [12, 12]);
});

test("a long step inside an epoch is interpolated at the speed, not jumped", () => {
  const clock = played(1, 40, 4);
  const arrived = (39 * FRAME_MS) / 4;
  clock.frameRead(140, arrived, false);
  near(clock.at(arrived), 40);
  assert.equal(clock.at(arrived + 1000), 140);
  near(clock.at(arrived + 250), 70);
});

test("a frame's epoch: the status's from its first publish on, the one before for older frames", () => {
  const status = { epoch: 7, epochPublish: 120 };
  assert.deepEqual([frameEpoch(120, status), frameEpoch(121, status)], [7, 7]);
  assert.equal(frameEpoch(119, status), 6);
});
