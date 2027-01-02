import assert from "node:assert/strict";
import { test } from "node:test";
import { DetailsAnswer as A } from "../../../scene/dist/interface.js";
import { UnitReports } from "./unit-reports.ts";

const UNIT = 5;

/** The unit's details in a frame: 200 health at most and this much paralyse damage. */
function sample(damage: number) {
  const bytes = new Uint8Array(A.humanName - A.status);
  const row = new DataView(bytes.buffer);
  row.setFloat32(A.maxHealth - A.status, 200, true);
  row.setFloat32(A.paralyzeDamage - A.status, damage, true);
  return { frame: 10, units: [{ id: UNIT, bytes }], gone: [] };
}

function reportsOf(damage: number): UnitReports {
  const reports = new UnitReports();
  reports.apply(sample(damage));
  return reports;
}

test("a unit's paralysis is told as a share of its health, also beyond the stun", () => {
  assert.deepEqual(reportsOf(50).states(), [{ id: UNIT, paralysis: 0.25, cloaked: false }]);
  assert.deepEqual(reportsOf(300).states(), [{ id: UNIT, paralysis: 1.5, cloaked: false }]);
});

test("the report is the same array until a unit's paralysis changes", () => {
  const reports = reportsOf(50);
  const before = reports.states();
  reports.apply(sample(50));
  assert.equal(reports.states(), before);
  reports.apply(sample(40));
  assert.notEqual(reports.states(), before);
});

test("a unit that recovered, died or was there before a seek is not told", () => {
  const recovered = reportsOf(50);
  recovered.apply(sample(0));
  const dead = reportsOf(50);
  dead.apply({ frame: 11, units: [], gone: [UNIT] });
  const sought = reportsOf(50);
  sought.reset();
  for (const reports of [recovered, dead, sought]) assert.deepEqual(reports.states(), []);
});
