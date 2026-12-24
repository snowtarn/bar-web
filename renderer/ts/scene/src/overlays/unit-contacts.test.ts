import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { DefShapes, INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { PLATE_FLOATS } from "./ground-plates.ts";
import { UnitContacts } from "./unit-contacts.ts";

// The contact under one unit at (10, 20, 30) whose box is 20 to each side.
function contactUnder(def: Partial<UnitDefInfo>, box = true): number[] {
  const shapes = new DefShapes(1);
  if (box) shapes.setBox(0, [-20, 0, -20], [20, 10, 20]);
  const contacts = new UnitContacts(shapes);
  contacts.setDefs([{ building: false, canFly: false, ...def } as UnitDefInfo]);
  const models = new Float32Array(INSTANCE_FLOATS);
  models.set([10, 20, 30, 0, 0, 0, 0, 1, 1]);
  contacts.write({ models, ranges: Uint32Array.of(0, 0, 1), rangeCount: 1 });
  return [...contacts.data.subarray(0, contacts.count * PLATE_FLOATS)];
}

test("a building's dirt lies around its footprint, whatever its blades reach", () => {
  assert.deepEqual(
    contactUnder({ building: true, footprintX: 80, footprintZ: 80 }),
    [10, 20, 30, 1, 1, 0, 68, 68, 40, 40, 28, 1],
  );
});

test("a unit that moves shades less than its box", () => {
  const [halfX = 0, , , building] = contactUnder({}).slice(8);
  assert.ok(halfX < 20);
  assert.equal(building, 0);
});

test("aircraft and units without a model touch nothing", () => {
  assert.deepEqual(contactUnder({ canFly: true }), []);
  assert.deepEqual(contactUnder({}, false), []);
});
