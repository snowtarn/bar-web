import assert from "node:assert/strict";
import { test } from "node:test";
import { difference, figures, spread } from "./figures.ts";

const TIMING = "frame,sim_ms\n99,1\n100,10\n101,20\n150,30\n199,40\n200,900\n";
const STATS =
  "frame,units,lua_heap_kib,wall_s\n0,2,0,0.5\n100,50,0,1.0\n200,80,0,3.0\n300,90,0,9.0\n";

test("the figures are of the heavy part's frames only", () => {
  assert.deepEqual(figures(TIMING, STATS, { from: 100, to: 200 }), {
    framesPerSecond: 50,
    meanMs: 25,
    medianMs: 20,
    p95Ms: 40,
    units: 80,
  });
});

test("a run that stopped before the heavy part has no figures", () => {
  assert.throws(
    () => figures(TIMING, STATS, { from: 500, to: 600 }),
    /logged no frames 500 to 600/,
  );
});

test("the spread of several runs", () => {
  assert.deepEqual(spread([2, 4, 6]), { mean: 4, deviation: 2, min: 2, max: 6 });
  assert.equal(spread([5]).deviation, 0);
});

test("the difference of two engines is taken pair by pair", () => {
  const slowingMachine = [100, 50, 25];
  const { percent, margin } = difference(
    slowingMachine,
    slowingMachine.map((fps) => fps * 1.1),
  );
  assert.ok(Math.abs(percent - 10) < 1e-9);
  assert.ok(margin < 1e-9);
});

test("runs that disagree have a wide margin", () => {
  const { percent, margin } = difference([100, 100], [90, 110]);
  assert.equal(Math.round(percent), 0);
  assert.ok(margin > 100);
});
