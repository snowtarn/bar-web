import assert from "node:assert/strict";
import { test } from "node:test";
import { ViewCopy } from "../reader/view-copy.ts";
import { FogBlend } from "./fog-blend.ts";

// A view of ally team 0 whose grids arrive when `arrive` is called.
function view(): { copy: ViewCopy; arrive: (frame: number, allyTeam?: number) => void } {
  const copy = new ViewCopy(4, 2, 2, 64);
  copy.allyTeam = 0;
  const arrive = (frame: number, allyTeam = 0) => {
    copy.allyTeam = allyTeam;
    copy.gridAllyTeam = allyTeam;
    copy.gridFrame = frame;
    copy.gridCopies++;
  };
  return { copy, arrive };
}

// Grids at frames 0, 15, 30, ... arriving every `ms`, the last at time `until`.
function steady(blend: FogBlend, v: ReturnType<typeof view>, ms: number, until: number): void {
  for (let now = 0, frame = 0; now <= until; now += ms, frame += 15) {
    v.arrive(frame);
    blend.update(v.copy, now);
  }
}

test("the first grid is shown at once", () => {
  const blend = new FogBlend();
  const v = view();
  v.arrive(0);
  blend.update(v.copy, 1000);
  assert.equal(blend.t, 1);
  assert.equal(blend.folds, 1);
});

test("a grid blends in over the interval grids have been coming at", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  assert.equal(blend.durationMs, 500);
  assert.equal(blend.t, 0);
  blend.update(v.copy, 1250);
  assert.equal(blend.t, 0.5);
  blend.update(v.copy, 1600);
  assert.equal(blend.t, 1);
});

test("an early grid starts from what is shown", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  blend.update(v.copy, 1300);
  v.arrive(45);
  blend.update(v.copy, 1300);
  assert.equal(blend.carried, 0.6);
  assert.equal(blend.t, 0);
});

test("a late grid leaves the fog at the last grid until it comes", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  blend.update(v.copy, 3000);
  assert.equal(blend.t, 1);
  v.arrive(45);
  blend.update(v.copy, 3000);
  assert.equal(blend.carried, 1);
  assert.equal(blend.durationMs, 500, "the shortest of the last intervals");
});

test("grids that skip unchanged ones blend over the shortest interval", () => {
  const blend = new FogBlend();
  const v = view();
  for (const [now, frame] of [
    [0, 0],
    [500, 15],
    [1500, 45],
    [2500, 75],
  ] as const) {
    v.arrive(frame);
    blend.update(v.copy, now);
  }
  assert.equal(blend.durationMs, 500);
});

test("the blend is clamped for grids that come very often or rarely", () => {
  const fast = new FogBlend();
  const v = view();
  steady(fast, v, 5, 20);
  assert.equal(fast.durationMs, 30);
  const slow = new FogBlend();
  const w = view();
  steady(slow, w, 4000, 8000);
  assert.equal(slow.durationMs, 1000);
});

test("another ally team or a view shown again is shown at once", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  v.arrive(45, 1);
  blend.update(v.copy, 1100);
  assert.equal(blend.t, 1, "another ally team");
  v.copy.allyTeam = -1;
  blend.update(v.copy, 1400);
  v.arrive(60, 1);
  blend.update(v.copy, 1500);
  assert.equal(blend.t, 1, "shown again");
});

test("after a restart the fog shows the newest grid at once, and the next grid too", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  blend.update(v.copy, 1250);
  assert.equal(blend.t, 0.5);
  blend.restart();
  assert.equal(blend.t, 1, "the blend under way ends");
  v.arrive(10);
  blend.update(v.copy, 1300);
  assert.deepEqual([blend.t, blend.durationMs], [1, 0], "the epoch's first grid");
  v.arrive(25);
  blend.update(v.copy, 1800);
  assert.equal(blend.t, 0, "the one after blends again");
});

test("grids far apart in game time (playing fast) still blend", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  v.arrive(9000);
  blend.update(v.copy, 1500);
  assert.equal(blend.t, 0);
});

test("a held blend is shown whatever the clock, and grids still arrive by the clock", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  blend.held = 0.25;
  blend.update(v.copy, 1600);
  assert.equal(blend.t, 0.25);
  v.arrive(45);
  blend.update(v.copy, 1600);
  assert.equal(blend.carried, 1, "the clock's blend, not the held one");
  assert.equal(blend.t, 0.25);
});

test("changes count the steps of a blend and new grids", () => {
  const blend = new FogBlend();
  const v = view();
  steady(blend, v, 500, 1000);
  const before = blend.changes;
  blend.update(v.copy, 1100);
  blend.update(v.copy, 1100);
  blend.update(v.copy, 1200);
  assert.equal(blend.changes - before, 2);
});
