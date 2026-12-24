import assert from "node:assert/strict";
import { test } from "node:test";
import { ParticleFloat, WEAPON_FLOATS } from "../../../scene/dist/index.js";
import { CLOUD_ATTRIBUTES } from "./clouds.ts";
import { glScissorY } from "./minimap.ts";
import { weaponCount } from "./shots.ts";

test("the minimap's scissor is counted from the bottom in GL", () => {
  assert.equal(glScissorY(10, 50, 400), 340);
});

test("weapons are counted as WGSL's arrayLength does, at least one", () => {
  assert.equal(weaponCount(0), 1);
  assert.equal(weaponCount(3 * WEAPON_FLOATS), 3);
});

test("cloud particles are read where particle-systems.ts writes them", () => {
  const offsets = CLOUD_ATTRIBUTES.map((a) => a.offset / 4);
  assert.deepEqual(offsets, [
    ParticleFloat.position,
    ParticleFloat.colour,
    ParticleFloat.shape,
    ParticleFloat.shape + 1,
    ParticleFloat.shape + 2,
  ]);
});
