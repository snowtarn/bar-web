import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { PLATE_FLOATS } from "./ground-plates.ts";
import { UnitContacts } from "./unit-contacts.ts";

// The contact under one unit at (10, 20, 30) whose footprint is 80 by 80.
function contactUnder(building: boolean): number[] {
  const contacts = new UnitContacts();
  contacts.setDefs([{ building, footprintX: 80, footprintZ: 80 } as UnitDefInfo]);
  const models = new Float32Array(INSTANCE_FLOATS);
  models.set([10, 20, 30, 0, 0, 0, 0, 1, 1]);
  contacts.write({ models, ranges: Uint32Array.of(0, 0, 1), rangeCount: 1 });
  return [...contacts.data.subarray(0, contacts.count * PLATE_FLOATS)];
}

test("a building's dirt lies around its footprint", () => {
  assert.deepEqual(contactUnder(true), [10, 20, 30, 1, 1, 0, 54, 54, 40, 40, 14, 0]);
});

test("a unit that moves has none", () => {
  assert.deepEqual(contactUnder(false), []);
});
