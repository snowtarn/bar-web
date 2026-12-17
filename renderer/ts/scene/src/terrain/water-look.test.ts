import assert from "node:assert/strict";
import { test } from "node:test";
import { FALLBACK_WATER, parseWaterLook, waterLook } from "./water-look.ts";

const ISTHMUS = "0.03,0.02,0.009,0.05,0.7,0.6,0,0.01,0.01,0.1,0.28,0.5,0.6,0.6,0.8,90,0.08,1.6,8";

test("a map's terms are read in their order", () => {
  const terms = parseWaterLook(ISTHMUS);
  assert.deepEqual(terms.absorb, [0.03, 0.02, 0.009]);
  assert.deepEqual(terms.min, [0, 0.01, 0.01]);
  assert.equal(terms.ambientFactor, 0.28);
  assert.deepEqual(terms.specularColour, [0.5, 0.6, 0.6]);
  assert.equal(terms.fresnelPower, 8);
});

test("a parameter with too few numbers is refused", () => {
  assert.throws(() => parseWaterLook("0.03,0.02"), /19 numbers/);
  assert.throws(() => parseWaterLook(ISTHMUS.replace("90", "x")), /19 numbers/);
});

test("the look keeps the interface's surface colour and falls back for the rest", () => {
  const look = waterLook([0.6, 0.7, 0.8], null);
  assert.deepEqual(look.surfaceColour, [0.6, 0.7, 0.8]);
  assert.deepEqual(look.base, FALLBACK_WATER.base);
});

test("the map's own terms replace the fallback's", () => {
  const look = waterLook([0.6, 0.7, 0.8], parseWaterLook(ISTHMUS));
  assert.deepEqual(look.base, [0.05, 0.7, 0.6]);
  assert.deepEqual(look.surfaceColour, [0.6, 0.7, 0.8]);
});
