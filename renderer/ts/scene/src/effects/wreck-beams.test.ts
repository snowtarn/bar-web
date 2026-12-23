import assert from "node:assert/strict";
import { test } from "node:test";
import { FeatureCopy } from "../reader/feature-copies.ts";
import { FeatureWord } from "../reader/layout.ts";
import type { FeatureDefInfo, UnitDefInfo } from "../reader/records.ts";
import { WRECK_BEAM_FLOATS, WreckBeams } from "./wreck-beams.ts";

const FEATURES = ["armcom_dead", "armcom_heap", "armstump_dead"].map(
  (name) => ({ name }) as FeatureDefInfo,
);
const UNITS = [
  { name: "armcom", commander: true },
  { name: "armstump", commander: false },
] as UnitDefInfo[];
const COLOURS = [
  [1, 0, 0],
  [0, 0, 1],
];

// The columns of one feature of definition `def` of team 1 at (10, 20, 30).
function columnsOf(def: number, beams = new WreckBeams()): number[] {
  const copy = new FeatureCopy(1);
  copy.words[FeatureWord.defTeamFlags] = def | (1 << 16);
  copy.floats.set([10, 20, 30], FeatureWord.position);
  beams.setDefs(FEATURES, UNITS);
  beams.update(copy, { ids: Uint32Array.of(0), count: 1 }, (team) => COLOURS[team] as number[]);
  return [...beams.data.subarray(0, beams.count * WRECK_BEAM_FLOATS)];
}

test("a commander's wreck has a column in its team's colour", () => {
  assert.deepEqual(columnsOf(0), [10, 20, 30, 0, 0, 0, 1, 0]);
});

test("a commander's heap, which cannot be resurrected, and other wrecks have none", () => {
  assert.deepEqual(columnsOf(1), []);
  assert.deepEqual(columnsOf(2), []);
});

test("the column goes with the wreck", () => {
  const beams = new WreckBeams();
  columnsOf(0, beams);
  beams.dirty = true;
  beams.update(new FeatureCopy(1), { ids: new Uint32Array(1), count: 0 }, () => [1, 1, 1]);
  assert.equal(beams.count, 0);
});
