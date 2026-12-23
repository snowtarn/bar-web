import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeInterface } from "./interface-judge.mjs";

// A result in which everything worked.
function passing() {
  return {
    bar: { shown: true, before: "1:00", after: "1:01", framesPlayed: 45 },
    panels: { minimap: { was: true, toggled: false, back: true } },
    seekForward: {
      target: 900,
      under: true,
      seek: { how: "reached", reachedAt: 905, framesDrawn: 12 },
      before: { speed: 1, paused: false },
      after: { speed: 1, paused: false },
    },
    seekBack: {
      from: 2000,
      shown: true,
      namesTime: true,
      closed: true,
      engineFrameAfter: 2010,
      seeking: false,
    },
    seekLandings: [
      { paused: false, target: 1000, shown: 1001, settled: null },
      { paused: true, target: 1500, shown: 1500, settled: 1501 },
    ],
    graphs: { teams: 2, bins: [30, 30], damageBins: [30, 30], lastBinAllowed: 31 },
    side: { chat: 5 },
    follow: { player: 0, off: 12 },
  };
}

test("a run in which every control did its part passes", () => {
  assert.deepEqual(judgeInterface(passing()), []);
});

test("a seek with too few frames drawn on the way fails", () => {
  const r = passing();
  r.seekForward.seek.framesDrawn = 1;
  assert.match(judgeInterface(r)[0], /only 1 frames were drawn while seeking/);
});

test("a seek that lands more than a few frames from its target fails, playing or paused", () => {
  const late = passing();
  late.seekLandings[1].settled = 1650;
  assert.match(
    judgeInterface(late)[0],
    /seek to frame 1500 while paused landed on 1650 \(150 frames off\)/,
  );
  const early = passing();
  early.seekLandings[0].shown = 930;
  assert.match(judgeInterface(early)[0], /while playing landed on 930 \(-70 frames off\)/);
});

test("seeks that all land late by a little fail as a whole", () => {
  const r = passing();
  for (const l of r.seekLandings) l.shown = l.settled = l.target + 40;
  assert.match(judgeInterface(r).at(-1), /typically/);
});

test("frames played after a seek ended do not count as landing late", () => {
  const r = passing();
  for (const l of r.seekLandings) {
    l.settled = null;
    l.shown = l.target + 20;
    l.seek = { shownAt: l.target + 1 };
  }
  assert.deepEqual(judgeInterface(r), []);
});

test("a seek that leaves the speed changed fails", () => {
  const r = passing();
  r.seekForward.after = { speed: 20, paused: false };
  assert.match(judgeInterface(r)[0], /after the seek/);
});

test("a seek back that does not ask first fails", () => {
  const r = passing();
  r.seekBack.shown = false;
  assert.match(judgeInterface(r)[0], /did not ask first/);
});

test("graphs that run past the frame simulated fail", () => {
  const r = passing();
  r.graphs.bins = [30, 40];
  assert.match(judgeInterface(r)[0], /past the frame simulated/);
});

test("a time label that does not move while playing fails", () => {
  const r = passing();
  r.bar.after = r.bar.before;
  assert.match(judgeInterface(r)[0], /time stayed/);
});

test("a damage curve drawn past the frame simulated fails", () => {
  const r = passing();
  r.graphs.curveAfterSimulated = 3;
  assert.match(judgeInterface(r)[0], /3 columns after the frame simulated/);
});

test("graphs without the engine's damage fail", () => {
  const r = passing();
  r.graphs.damageBins = [30, 0];
  assert.match(judgeInterface(r)[0], /damage is not in the graphs/);
});

test("skipped steps are no problem", () => {
  const r = passing();
  r.seekForward = { skipped: "too near the end" };
  r.seekBack = { skipped: "too near the start" };
  r.follow = { skipped: "no cameras" };
  assert.deepEqual(judgeInterface(r), []);
});
