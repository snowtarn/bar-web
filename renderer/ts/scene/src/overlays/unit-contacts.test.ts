import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { PLATE_FLOATS } from "./ground-plates.ts";
import { CONTACT_FLOATS, UnitContacts } from "./unit-contacts.ts";

// The contacts under units at these places along x, whose footprint is 80 by 80.
function contactsAt(places: readonly number[], building = true): number[][] {
  const contacts = new UnitContacts();
  contacts.setDefs([{ building, footprintX: 80, footprintZ: 80 } as UnitDefInfo]);
  const models = new Float32Array(INSTANCE_FLOATS * places.length);
  for (const [i, x] of places.entries())
    models.set([x, 20, 30, 0, 0, 0, 0, 1, 1], i * INSTANCE_FLOATS);
  contacts.write({ models, ranges: Uint32Array.of(0, 0, places.length), rangeCount: 1 });
  return Array.from({ length: contacts.count }, (_, i) => [
    ...contacts.data.subarray(i * CONTACT_FLOATS, (i + 1) * CONTACT_FLOATS),
  ]);
}

const neighbours = (contact: number[]) => contact.slice(PLATE_FLOATS).filter((i) => i >= 0);

test("a building's dirt lies around its footprint", () => {
  const [contact] = contactsAt([10]);
  assert.deepEqual(contact?.slice(0, PLATE_FLOATS), [10, 20, 30, 1, 1, 0, 54, 54, 40, 40, 14, 0]);
});

test("a unit that moves has none", () => {
  assert.deepEqual(contactsAt([10], false), []);
});

test("buildings side by side name each other, one far away none", () => {
  assert.deepEqual(contactsAt([1000, 90, 0]).map(neighbours), [[], [2], [1]]);
});
