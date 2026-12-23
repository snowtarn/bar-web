import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { PLATE_FLOATS } from "./ground-plates.ts";
import { WreckPlates } from "./wreck-plates.ts";

const KEY_BASE = 100; // features' model keys follow the units'
const WRECK = 0;
const TREE = 1;
const def = (model: string) => ({ model, height: 12 }) as FeatureDefInfo;

const UNTURNED = [0, 0, 0, 1];
const QUARTER_TURN = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // its front (z) looks along x

// The plates under one feature of definition `feature` at (10, 20, 30).
function platesUnder(feature: number, turn = UNTURNED): number[] {
  const plates = new WreckPlates();
  plates.setDefs([def("Units/armFus_dead.s3o"), def("tree.s3o")]);
  plates.setPlates({ armfus_dead: [40, 30, 16, 0.5, 0, 8] });
  const models = new Float32Array(INSTANCE_FLOATS);
  models.set([10, 20, 30, 0, ...turn, 1]);
  const ranges = new Uint32Array([KEY_BASE + feature, 0, 1]);
  plates.write({ models, ranges, rangeCount: 1 }, KEY_BASE);
  return [...plates.data.subarray(0, plates.count * PLATE_FLOATS)];
}

test("a wreck has its model's blob, on a plate that holds its soft edge", () => {
  assert.deepEqual(platesUnder(WRECK), [10, 20, 38, 0.5, 1, 0, 56, 46, 40, 30, 16, 12]);
});

test("the blob's middle turns with the wreck", () => {
  const [x = 0, , z = 0] = platesUnder(WRECK, QUARTER_TURN);
  assert.deepEqual([x, z].map(Math.round), [18, 30]);
});

test("a feature the table does not name has none", () => {
  assert.deepEqual(platesUnder(TREE), []);
});
