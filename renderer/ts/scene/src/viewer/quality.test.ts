import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Effect,
  effectBits,
  isPreset,
  PRESETS,
  PROJECTILE_MODEL_PIXELS,
  preset,
} from "./quality.ts";

test("the effect bits are those of the effects turned on", () => {
  const q = preset("low");
  q.effects.haze = true;
  q.effects.skyLight = true;
  assert.equal(effectBits(q), Effect.waterSky | Effect.haze | Effect.skyLight);
});

test("low draws the water's sky; medium and high the ground's specular as well", () => {
  assert.equal(PRESETS.low.effects.waterSky, true);
  assert.equal(PRESETS.low.effects.groundSpecular, false);
  assert.equal(PRESETS.medium.effects.groundSpecular, true);
  assert.equal(PRESETS.high.effects.groundSpecular, true);
});

test("each effect has a bit of its own", () => {
  const bits = Object.values(Effect);
  assert.equal(new Set(bits).size, bits.length);
  for (const bit of bits) assert.equal(bit & (bit - 1), 0);
});

test("a preset is copied, so changing it leaves the preset as it is", () => {
  const q = preset("high");
  q.effects.haze = !q.effects.haze;
  q.samples = 8;
  assert.notEqual(PRESETS.high.effects.haze, q.effects.haze);
  assert.notEqual(PRESETS.high.samples, 8);
});

test("knows the preset names", () => {
  assert.equal(isPreset("medium"), true);
  assert.equal(isPreset("best"), false);
  assert.equal(isPreset("toString"), false);
});

test("the low preset draws projectile models only from larger on screen than the others", () => {
  assert.equal(PRESETS.low.projectileModelPixels, PROJECTILE_MODEL_PIXELS.low);
  assert.equal(PRESETS.medium.projectileModelPixels, PROJECTILE_MODEL_PIXELS.standard);
  assert.ok(PROJECTILE_MODEL_PIXELS.low > PROJECTILE_MODEL_PIXELS.standard);
});

test("the low preset draws the terrain with half the cells of the others", () => {
  assert.equal(PRESETS.medium.terrainCells, 512 * 512);
  assert.equal(PRESETS.high.terrainCells, 512 * 512);
  assert.equal(PRESETS.low.terrainCells, 256 * 512);
});

test("hills throw shadows in medium and high, not in low", () => {
  assert.equal(PRESETS.low.groundShade, false);
  assert.ok(PRESETS.medium.groundShade && PRESETS.high.groundShade);
});

test("shots light the ground in medium and high, not in low", () => {
  assert.equal(PRESETS.low.lightMapSize, 0);
  assert.ok(PRESETS.medium.lightMapSize > 0 && PRESETS.high.lightMapSize > 0);
});

test("ultra is high with the looks being tried out, and detailed models, which no other preset has", () => {
  const { look, blasts, levelErrorPixels, ...rest } = preset("ultra");
  assert.deepEqual(rest, preset("high"));
  assert.ok(look && blasts && levelErrorPixels);
  for (const { look, blasts, levelErrorPixels } of [PRESETS.low, PRESETS.medium, PRESETS.high])
    assert.deepEqual([look, blasts, levelErrorPixels], [undefined, undefined, undefined]);
});
