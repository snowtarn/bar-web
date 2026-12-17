import assert from "node:assert/strict";
import { test } from "node:test";
import { EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { atlasRects, Craters } from "./craters.ts";

const LASER: WeaponDefInfo = {
  id: 0,
  present: true,
  harmless: false,
  nuclear: false,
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

// An explosion of the laser at (x, 20, z) in simulation frame `frame`.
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
  c.takeEvents(explosion(64, 96), 1);
  c.update(100);
  assert.equal(c.count, 1);
  assert.deepEqual([...c.data.subarray(0, 2)], [64, 96]);
  assert.equal(c.data[8], 100);
});

test("an explosion read twice leaves one crater", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1);
  c.takeEvents(explosion(64, 96), 1);
  c.update(100);
  assert.equal(c.count, 1);
});

test("an explosion of another epoch leaves none", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 2);
  c.update(100);
  assert.equal(c.count, 0);
});

test("a crater goes when it has faded", () => {
  const c = craters();
  c.takeEvents(explosion(64, 96), 1);
  c.update(100);
  const life = (c.data[9] as number) / (c.data[10] as number);
  c.update(100 + Math.ceil(life));
  assert.equal(c.count, 0);
});

test("no crater is drawn before the atlas is known", () => {
  const c = new Craters(FLAT_MAP);
  c.setWeapons([LASER], false);
  c.takeEvents(explosion(64, 96), 1);
  c.update(100);
  assert.equal(c.count, 0);
});
