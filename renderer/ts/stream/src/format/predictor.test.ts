import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeComponent, encodeComponent, Predictor } from "./predictor.ts";
import { floatSteps } from "./quantise.ts";

const Q = floatSteps(1);

// Codes a series of one component of one entity both ways; the residuals stored and the values held.
function code(values: number[], deadZone = 0) {
  const enc = new Predictor(1);
  const dec = new Predictor(1);
  const stored: (number | null)[] = [];
  const held: number[] = [];
  for (const v of values) {
    const r = encodeComponent(enc, Q, 9, 0, v, deadZone);
    enc.markKnown(9);
    stored.push(r);
    held.push(decodeComponent(dec, Q, 9, 0, r));
    dec.markKnown(9);
  }
  return { stored, held };
}

test("a steady motion is stored as zero residuals; a value that stays is not stored", () => {
  const { stored, held } = code([5, 7, 9, 11, 11, 11]);
  assert.deepEqual(stored, [5, 2, 0, 0, null, null]);
  assert.deepEqual(held, [5, 7, 9, 11, 11, 11]);
});

test("changes within the dead zone are not stored and the held value stays", () => {
  const { stored, held } = code([100, 101, 99, 104], 2);
  assert.deepEqual(stored, [100, null, null, 4]);
  assert.deepEqual(held, [100, 100, 100, 104]);
});

test("an entity not known yet is predicted as 0; its arrays grow", () => {
  const p = new Predictor(2, 1);
  assert.equal(encodeComponent(p, Q, 1000, 1, 0, 0), null);
  assert.equal(encodeComponent(p, Q, 1000, 0, 3, 5), 3);
  assert.ok(p.capacity > 1000);
});
