import assert from "node:assert/strict";
import { test } from "node:test";
import { DetailsAnswer as A } from "../../../scene/dist/interface.js";
import { UnitReports } from "./unit-reports.ts";

function sample(damage: number, shield = 0, from = 0, until = 0) {
  const bytes = new Uint8Array(A.humanName - A.status);
  const row = new DataView(bytes.buffer);
  row.setFloat32(A.maxHealth - A.status, 200, true);
  row.setFloat32(A.paralyzeDamage - A.status, damage, true);
  row.setUint32(A.shieldPercent - A.status, shield, true);
  row.setInt32(A.reloadFrom - A.status, from, true);
  row.setInt32(A.reloadUntil - A.status, until, true);
  return { frame: 10, units: [{ id: 5, bytes }], gone: [] };
}

test("old recordings still give partial paralysis without shield or reload data", () => {
  const reports = new UnitReports();
  reports.apply(sample(50));
  assert.deepEqual(reports.current(), {
    states: [{ id: 5, paralysis: 0.25, cloaked: false }],
    bars: [],
  });
});

test("reports are stable until a change, death or seek", () => {
  const reports = new UnitReports();
  const active = sample(300, 41, -60, 180);
  const none = { states: [], bars: [] };
  reports.apply(active);
  const report = reports.current();
  assert.deepEqual(report, {
    states: [{ id: 5, paralysis: 1.5, cloaked: false }],
    bars: [
      { id: 5, bar: "shield", value: 0.41 },
      { id: 5, bar: "reload", value: [-60, 180] },
    ],
  });
  reports.apply(active);
  assert.equal(reports.current(), report);
  reports.apply(sample(0, 100));
  assert.deepEqual(reports.current(), none);
  reports.apply(active);
  reports.apply({ frame: 11, units: [], gone: [5] });
  assert.deepEqual(reports.current(), none);
  reports.apply(active);
  reports.reset();
  assert.deepEqual(reports.current(), none);
});
