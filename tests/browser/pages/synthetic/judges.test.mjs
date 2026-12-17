import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fogEdge,
  judgeBar,
  judgeConstruction,
  judgeFeatures,
  judgeFog,
  judgeFogBlend,
  judgeFogEdge,
  judgeHidden,
  judgeMinimap,
  judgePartMoves,
  judgeRing,
  judgeShots,
  judgeTilt,
} from "./judges.mjs";

const overlap = (overlap, a = 1000, b = a) => ({ overlap, a, b });

test("a part that turned while the rest stayed passes", () => {
  assert.deepEqual(judgePartMoves(overlap(0.99), overlap(0.5)), []);
});

test("a turned part on the same pixels fails", () => {
  assert.equal(judgePartMoves(overlap(0.99), overlap(0.97)).length, 1);
});

test("fixed parts that moved fail", () => {
  assert.equal(judgePartMoves(overlap(0.6), overlap(0.5)).length, 1);
});

test("parts too small to see are not judged", () => {
  assert.match(judgePartMoves(overlap(1), overlap(0, 5))[0], /too few pixels/);
});

const drawnAt = (pixels, x, y, ex, ey) => ({ seen: { pixels, x, y }, expected: { x: ex, y: ey } });

test("a projectile and an explosion drawn where the interface puts them pass", () => {
  const drawn = {
    projectile: drawnAt(40, 100, 50, 102, 49),
    explosion: drawnAt(300, 400, 60, 400, 64),
  };
  assert.deepEqual(judgeShots(drawn, 800), []);
});

test("a projectile not drawn, or drawn elsewhere, fails", () => {
  assert.deepEqual(judgeShots({ projectile: drawnAt(0, Number.NaN, Number.NaN, 10, 10) }, 800), [
    "the projectile has 0 pixels",
  ]);
  assert.deepEqual(judgeShots({ explosion: drawnAt(300, 100, 100, 140, 100) }, 800), [
    "the explosion is drawn 40.0 pixels from where the interface puts it",
  ]);
});

// ---- the battlefield ----

const extent = (pixels, x, y, minY = y - 10, maxY = y + 10) => ({ pixels, x, y, minY, maxY });

test("a tilted unit that leans as its orientation says passes; one drawn upright fails", () => {
  const upright = extent(500, 100, 100);
  const shift = { x: -20, y: 2 };
  assert.deepEqual(judgeTilt({ upright, tilted: extent(500, 82, 101), expectedShift: shift }), []);
  assert.deepEqual(judgeTilt({ upright, tilted: upright, expectedShift: shift }), [
    "the tilted model moved 0.0 pixels, its orientation 20.1",
  ]);
  assert.match(
    judgeTilt({ upright, tilted: extent(500, 118, 100), expectedShift: shift })[0],
    /radians off/,
  );
});

test("a unit being built passes drawn whole with its top in team colour; cut or untinted fails", () => {
  const whole = extent(1000, 100, 100, 50, 150);
  const team = [0.9, 0.4, 0.16];
  const frame = { whole, building: extent(800, 100, 100, 52, 150), teamColour: team };
  assert.deepEqual(judgeConstruction({ ...frame, upperColour: [0.85, 0.4, 0.2] }), []);
  assert.deepEqual(
    judgeConstruction({ ...frame, building: extent(500, 100, 125, 100, 150), upperColour: team }),
    [
      "the unit being built has 50% of its built pixels",
      "the unit being built reaches 50% less high",
    ],
  );
  assert.match(
    judgeConstruction({ ...frame, upperColour: [0.3, 0.3, 0.3] })[0],
    /not in its team colour/,
  );
});

test("a health bar above the unit, filled as far as its health, passes", () => {
  const unit = extent(800, 100, 100);
  const bar = extent(60, 100, 60);
  assert.deepEqual(judgeBar({ bar, unit, fill: 0.27, health: 0.25 }), []);
  assert.deepEqual(judgeBar({ bar: extent(0, NaN, NaN), unit, fill: 0, health: 0.25 }), [
    "the health bar has 0 pixels",
  ]);
  assert.deepEqual(judgeBar({ bar, unit, fill: 0.9, health: 0.25 }), [
    "the health bar is 90% full, the unit's health 25%",
  ]);
});

test("features drawn where the table puts them pass; missing ones fail", () => {
  const at = { x: 100, y: 100 };
  assert.deepEqual(judgeFeatures({ wreck: { seen: extent(100, 103, 98), expected: at } }, 800), []);
  assert.deepEqual(judgeFeatures({ tree: { seen: extent(0, NaN, NaN), expected: at } }, 800), [
    "the tree has 0 pixels",
  ]);
});

const box = (pixels, minX, minY, maxX, maxY) => ({ pixels, minX, minY, maxX, maxY });

test("a ring centred under the unit and around it passes; off it, too small or left after deselecting fails", () => {
  const unit = box(500, 90, 60, 110, 100);
  const ring = box(300, 70, 85, 130, 115);
  const base = { x: 100, y: 100 };
  assert.deepEqual(judgeRing({ ring, unit, base, afterDeselect: 0 }), []);
  assert.match(
    judgeRing({ ring, unit, base: { x: 160, y: 100 }, afterDeselect: 0 })[0],
    /from the unit's base/,
  );
  assert.deepEqual(judgeRing({ ring: box(3, 0, 0, 1, 1), unit, base, afterDeselect: 0 }), [
    "the selection ring has 3 pixels",
  ]);
  assert.deepEqual(judgeRing({ ring, unit, base, afterDeselect: 12 }), [
    "12 ring pixels after deselecting",
  ]);
});

test("a unit the team does not see must not be drawn, one it sees must", () => {
  assert.deepEqual(judgeHidden({ unseen: 0, seen: 900 }), []);
  assert.deepEqual(judgeHidden({ unseen: 900, seen: 900 }), [
    "the unit the team does not see has 900 model pixels",
  ]);
});

test("unseen ground darker than seen ground passes; the same brightness fails", () => {
  assert.deepEqual(judgeFog({ teamView: 0.34, fullView: 0.75 }), []);
  assert.deepEqual(judgeFog({ teamView: 0.75, fullView: 0.75 }), [
    "the unseen ground is 100% as bright as in the full view, against the seen",
  ]);
});

test("the fog halfway between two grids is halfway between them", () => {
  assert.deepEqual(judgeFogBlend({ before: 0.45, between: 0.72, after: 1 }), []);
  assert.deepEqual(judgeFogBlend({ before: 0.45, between: 0.45, after: 1 }), [
    "halfway between the grids the fog is 0.450, not 0.725",
  ]);
  assert.deepEqual(judgeFogBlend({ before: 0.9, between: 0.95, after: 1 }), [
    "the fog went from 0.900 to 1.000 between the grids",
  ]);
});

test("a soft fog edge passes, a stepping one fails", () => {
  const soft = Array.from(
    { length: 40 },
    (_, i) => 0.45 + 0.55 * Math.min(1, Math.max(0, (i - 10) / 20)),
  );
  assert.deepEqual(judgeFogEdge(fogEdge(soft)), []);
  const hard = Array.from({ length: 40 }, (_, i) => (i < 20 ? 0.45 : 1));
  assert.deepEqual(judgeFogEdge(fogEdge(hard)), [
    "the fog's edge steps by 100% of its range in a pixel",
    "the fog's edge is 0 pixels wide",
  ]);
});

test("a minimap drawn every frame passes; one that holds a frame fails", () => {
  const moving = {
    outlines: [
      [10, 10],
      [12, 10],
      [14, 10],
    ],
    dots: 5,
    framesDrawn: 60,
    minimapFrames: 60,
  };
  assert.deepEqual(judgeMinimap(moving), []);
  const held = {
    outlines: [
      [10, 10],
      [10, 10],
      [14, 10],
    ],
    dots: 5,
    framesDrawn: 60,
    minimapFrames: 15,
  };
  assert.deepEqual(judgeMinimap(held), [
    "the outline did not move from frame 0 to 1: the minimap lags the frames",
    "the minimap was drawn in 15 of 60 frames",
  ]);
});
