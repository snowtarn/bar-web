import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import {
  atlasRects,
  CRATER_FLOATS,
  CRATERS_DROPPED_AT_ONCE,
  Craters,
  MAX_CRATERS,
} from "./craters.ts";
import { FULL_SIGHT } from "./sight-watch.ts";

const LASER: WeaponDefInfo = {
  id: 0,
  present: true,
  harmless: false,
  nuclear: false,
  paralyser: false,
  damage: 0,
  kind: ShotKind.Laser,
  colour: [1, 1, 1],
  size: 1,
  thickness: 1,
  areaOfEffect: 50,
  range: 600,
  name: "laser",
  model: "",
};
const FLAT_MAP = { heights: new Float32Array(4).fill(20), width: 2, height: 2, squareSize: 8 };
const TABLE = `local atlas = {
  width = 4096,
  height = 4096,
  ["luaui/images/decals_gl4/groundScars/T_GroundCrack_10_a.tga"] = {0.375,0.5,0.625,0.75,512,512},
  ["luaui/images/decals_gl4/groundScars/T_GroundCrack_17_a.tga"] = {0.625,0.75,0.75,0.875,512,512},
  ["luaui/images/decals_gl4/groundScars/T_GroundCrack_21_a.tga"] = {0.0,0.5,0.0,0.5,2048,2048},
  ["luaui/images/decals_gl4/footprints/f_corkorg_a.png"] = {0,0.1,0,0.1,256,256},
}`;

// An explosion of team 0's laser at (x, 20, z) in simulation frame `frame`.
function explosion(x: number, z: number, frame = 100): EventCopy {
  const copy = new EventCopy(1);
  copy.words[EventWord.frame] = frame;
  copy.words[EventWord.typeKindWeapon] = EventType.Explosion;
  copy.floats.set([x, 20, z], EventWord.position);
  copy.words[EventWord.epoch] = 1;
  copy.count = 1;
  return copy;
}

function craters(): Craters {
  const c = new Craters(FLAT_MAP);
  c.setWeapons([LASER], false);
  c.setAtlas(atlasRects(TABLE));
  return c;
}

test("the atlas table gives the ground scars' rectangles, padded by 8 of 512 texels", () => {
  const rects = atlasRects(TABLE);
  assert.deepEqual(
    [...rects.keys()],
    ["t_groundcrack_10_a", "t_groundcrack_17_a", "t_groundcrack_21_a"],
  );
  const pad = 8 / 4096;
  assert.deepEqual(rects.get("t_groundcrack_10_a"), [
    0.375 + pad,
    0.5 - pad,
    0.625 + pad,
    0.75 - pad,
  ]);
});

test("an explosion leaves a crater where it was", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.update(100);
  assert.equal(c.count, 1);
  assert.deepEqual([...c.data.subarray(0, 2)], [64, 96]);
  assert.equal(c.data[8], 100);
});

test("an explosion read twice leaves one crater", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.update(100);
  assert.equal(c.count, 1);
});

test("an explosion of another epoch leaves none", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 2, FULL_SIGHT);
  c.update(100);
  assert.equal(c.count, 0);
});

test("a crater goes when it has faded", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.update(100);
  const life = (c.data[9] as number) / (c.data[10] as number);
  c.update(100 + Math.ceil(life));
  assert.equal(c.count, 0);
});

test("no crater is drawn before the atlas is known", () => {
  const c = new Craters(FLAT_MAP);
  c.setWeapons([LASER], false);
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.update(100);
  assert.equal(c.count, 0);
});

// A view that sees nothing now; team `own` is of it.
const blind = (own: number) => ({
  allyTeam: own,
  sees: () => false,
  owns: (team: number) => team === own,
});

// How many of the craters are drawn.
function shown(c: Craters): number {
  c.update(100);
  return c.count;
}

test("an explosion out of sight leaves a crater only for the team that made it", () => {
  for (const [own, count] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const c = craters();
    c.lookAgain(blind(own));
    c.takeEvents(explosion(64, 96), 1, blind(own));
    assert.equal(shown(c), count, `team ${own}`);
  }
});

test("another view shows the craters in its sight", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.lookAgain(blind(1));
  assert.equal(shown(c), 0);
  c.lookAgain(FULL_SIGHT);
  assert.equal(shown(c), 1);
});

test("a crater a team saw is still there when its view is shown again", () => {
  const c = craters();
  const seeing = { ...blind(1), sees: () => true };
  c.lookAgain(seeing);
  c.takeEvents(explosion(64, 96), 1, seeing);
  c.lookAgain(blind(2));
  assert.equal(shown(c), 0);
  c.lookAgain(blind(1));
  assert.equal(shown(c), 1);
});

test("writing the craters anew allocates nothing", () => {
  const c = craters();
  for (let i = 0; i < 8; i++) c.takeEvents(explosion(64 * i, 96), 1, FULL_SIGHT);
  const bytes = bytesPerCall(() => {
    c.lookAgain(FULL_SIGHT); // the data is written again
    c.update(100);
  });
  assert.equal(c.count, 8);
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes`);
});

// Explosions `first` to `end` (not included), each at x = 64 times its number, in frame `frame`.
function explode(c: Craters, first: number, end: number, frame = 100): void {
  for (let i = first; i < end; i++) c.takeEvents(explosion(64 * i, 96, frame), 1, FULL_SIGHT);
}

const firstX = (c: Craters) => c.data[0];

test("only a new crater has changed since the build before it", () => {
  const c = craters();
  explode(c, 0, 5);
  c.update(100);
  const seen = c.builds;
  explode(c, 10, 11); // clear of the others
  c.update(100);
  assert.equal(c.count, 6);
  assert.equal(c.changedSince(seen), 5);
  assert.equal(c.changedSince(seen - 1), 0); // who missed a build takes all
});

test("a crater out of sight changes nothing drawn", () => {
  const c = craters();
  explode(c, 0, 2);
  c.update(100);
  const seen = c.builds;
  c.takeEvents(explosion(640, 96), 1, blind(1));
  c.update(100);
  assert.equal(c.builds, seen);
});

test("faded craters go together, and those after them have changed", () => {
  const c = craters();
  const late = 1e6; // the others have faded by then
  explode(c, 0, CRATERS_DROPPED_AT_ONCE - 1);
  explode(c, 100, 101, late);
  c.update(late);
  assert.equal(c.count, CRATERS_DROPPED_AT_ONCE);
  const seen = c.builds;
  explode(c, 200, 201);
  c.update(late);
  assert.equal(c.count, 1);
  assert.equal(firstX(c), 6400);
  assert.equal(c.changedSince(seen), 0);
});

test("the oldest go when there are too many, some at a time", () => {
  const c = craters();
  explode(c, 0, MAX_CRATERS);
  c.update(100);
  assert.equal(c.count, MAX_CRATERS);
  explode(c, MAX_CRATERS, MAX_CRATERS + 1);
  c.update(100);
  assert.equal(c.count, MAX_CRATERS - CRATERS_DROPPED_AT_ONCE);
});

// The crowd of the crater in slot `slot`, once its change is over.
const crowdOf = (c: Craters, slot: number) => c.data[slot * CRATER_FLOATS + 18] as number;

// Adds `count` explosions from frame `frame` on, a frame apart, each `step` elmos on from the last.
function addPile(c: Craters, count: number, frame: number, step = 0): void {
  for (let i = 0; i < count; i++)
    c.takeEvents(explosion(64 + i * step, 96, frame + i), 1, FULL_SIGHT);
  c.update(frame + count);
}

function pile(count: number, step = 0): Craters {
  const c = craters();
  addPile(c, count, 100, step);
  return c;
}

// The alphas at the place `x` together, each thinned by its crowd as the shaders do it.
function alphaAt(c: Craters, x: number): number {
  let sum = 0;
  for (let slot = 0; slot < c.count; slot++) {
    const [cx = 0, , radius = 0] = c.data.subarray(slot * CRATER_FLOATS);
    const [start = 0, , max = 0] = c.data.subarray(slot * CRATER_FLOATS + 9);
    if (Math.abs(cx - x) < radius / 2) sum += Math.min(start, max) / (1 + 0.5 * crowdOf(c, slot));
  }
  return sum;
}

test("a crater alone has no crowd, nor have those side by side", () => {
  const c = pile(3, 128);
  assert.deepEqual([crowdOf(c, 0), crowdOf(c, 1), crowdOf(c, 2)], [0, 0, 0]);
});

test("craters on one spot darken it more the more they are, up to a limit", () => {
  const sums = [1, 2, 5, 200].map((count) => alphaAt(pile(count), 64));
  assert.deepEqual(
    sums,
    sums.toSorted((a, b) => a - b),
  );
  assert.ok((sums[3] as number) < 2.5, `${sums}`);
});

test("a dense line of craters is as dark at its start and middle as at its end", () => {
  const c = pile(200, 2);
  for (const x of [64, 264, 462]) {
    const sum = alphaAt(c, x);
    assert.ok(sum > 1 && sum < 2.5, `${sum} at ${x}`);
  }
});

test("a crater out of sight is in no crowd", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1, FULL_SIGHT);
  c.takeEvents(explosion(64, 96, 101), 1, blind(1));
  c.update(101);
  assert.equal(crowdOf(c, 0), 0);
});

test("a crater whose crowd grew is uploaded again", () => {
  const c = craters();
  explode(c, 0, 5);
  c.update(100);
  const seen = c.builds;
  c.takeEvents(explosion(64 * 2, 96, 101), 1, FULL_SIGHT);
  c.update(101);
  assert.ok(c.changedSince(seen) <= 2);
});

test("writing the craters again leaves their crowds", () => {
  const c = pile(2);
  const crowd = crowdOf(c, 0);
  c.setAtlas(atlasRects(TABLE));
  c.update(102);
  assert.equal(crowdOf(c, 0), crowd);
});

test("craters that have faded leave the crowds", () => {
  const c = craters();
  addPile(c, CRATERS_DROPPED_AT_ONCE, 100);
  addPile(c, 1, 1000);
  assert.ok(crowdOf(c, c.count - 1) > 10);
  for (let frame = 1100; c.count > 1; frame += 10) c.update(frame);
  assert.equal(c.count, 1);
  assert.ok(crowdOf(c, 0) < 1e-6);
});
