import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall, NO_ALLOCATION } from "../../../renderer/ts/scene/src/testing/alloc-meter.ts";
import { Click } from "../data/track.mjs";
import {
  BLEND_FRAMES,
  CursorTimeline,
  FADE_FRAMES,
  IDLE_FRAMES,
  KEEP_PARTS,
  PULSE_FRAMES,
} from "./timeline.mjs";

// A decoded part of one player: samples [[frame, x, z]], clicks [[frame, kind, x, z]].
function playerPart(player, samples, clicks = []) {
  return {
    player,
    frames: Int32Array.from(samples, (s) => s[0]),
    xs: Float32Array.from(samples, (s) => s[1]),
    zs: Float32Array.from(samples, (s) => s[2]),
    clickFrames: Int32Array.from(clicks, (c) => c[0]),
    clickKinds: Uint8Array.from(clicks, (c) => c[1]),
    clickXs: Float32Array.from(clicks, (c) => c[2]),
    clickZs: Float32Array.from(clicks, (c) => c[3]),
  };
}

// A timeline of one part (frames 0..9999) holding these players.
function timeline(...players) {
  const t = new CursorTimeline({
    partFrames: 10000,
    parts: [{}],
    players: players.map((p) => p.player),
  });
  t.add(0, { firstFrame: 0, players });
  return t;
}

const all = new Uint8Array(256).fill(1);

// [x, z, alpha] of the first cursor shown at time t, or null.
function cursorAt(t, frame, shown = all) {
  const f = t.at(frame, shown);
  return f.count === 0 ? null : [f.xs[0], f.zs[0], f.alphas[0]];
}

test("a cursor waits, then eases into its next sample, arriving at the sample's frame", () => {
  const t = timeline(
    playerPart(0, [
      [100, 0, 0],
      [104, 40, 80],
    ]),
  );
  assert.deepEqual(cursorAt(t, 100), [0, 0, 1]);
  assert.deepEqual(cursorAt(t, 102), [20, 40, 1]); // halfway, the ease's middle
  assert.deepEqual(cursorAt(t, 104), [40, 80, 1]);
  assert.equal(cursorAt(t, 99), null); // nothing sent yet
});

test("after a long still spell the move takes at most the blend's length", () => {
  const t = timeline(
    playerPart(0, [
      [0, 0, 0],
      [300, 90, 90],
    ]),
  );
  assert.deepEqual(cursorAt(t, 300 - BLEND_FRAMES), [0, 0, 1]);
  assert.deepEqual(cursorAt(t, 300), [90, 90, 1]);
  assert.deepEqual(cursorAt(t, 400), [90, 90, 1]); // the last sample: it stays
});

test("a cursor that sent nothing for a while fades and goes", () => {
  const t = timeline(playerPart(0, [[0, 5, 5]]));
  assert.equal(cursorAt(t, IDLE_FRAMES - FADE_FRAMES)[2], 1);
  assert.equal(cursorAt(t, IDLE_FRAMES - FADE_FRAMES / 2)[2], 0.5);
  assert.equal(cursorAt(t, IDLE_FRAMES), null);
});

test("only the players the view shows are placed", () => {
  const t = timeline(playerPart(0, [[0, 1, 1]]), playerPart(1, [[0, 2, 2]]));
  const shown = new Uint8Array(256);
  shown[1] = 1;
  const f = t.at(10, shown);
  assert.equal(f.count, 1);
  assert.equal(f.players[0], 1);
});

test("a click pulses for its length from its frame", () => {
  const t = timeline(playerPart(0, [[0, 0, 0]], [[50, Click.Move, 7, 8]]));
  assert.equal(t.at(49, all).pulses, 0);
  const f = t.at(50 + PULSE_FRAMES / 2, all);
  assert.equal(f.pulses, 1);
  assert.deepEqual(
    [f.pulseKinds[0], f.pulseXs[0], f.pulseZs[0], f.pulseAges[0]],
    [Click.Move, 7, 8, 0.5],
  );
  assert.equal(t.at(50 + PULSE_FRAMES, all).pulses, 0);
});

test("the parts wanted are the play head's and the next; far ones are let go", () => {
  const t = new CursorTimeline({ partFrames: 100, parts: Array(10).fill({}), players: [0] });
  assert.deepEqual(t.missing(150), [1, 2]);
  assert.deepEqual(t.missing(950), [9]);
  for (let k = 0; k < 6; k++) t.add(k, { firstFrame: k * 100, players: [] });
  assert.equal(t.parts.size, KEEP_PARTS);
  assert.ok(t.parts.has(5) && !t.parts.has(0));
});

test("placing cursors allocates nothing", () => {
  const samples = Array.from({ length: 1000 }, (_, i) => [i * 5, i, i]);
  const t = timeline(
    ...Array.from({ length: 16 }, (_, p) => playerPart(p, samples, [[100, 1, 0, 0]])),
  );
  // whole frames: a fractional time is a number the caller boxes, not this code
  const times = Int32Array.from({ length: 1500 }, (_, i) => i * 3);
  let i = 0;
  const bytes = bytesPerCall(() => {
    t.at(times[i], all);
    i = i === 1499 ? 0 : i + 1;
  });
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per frame`);
});
