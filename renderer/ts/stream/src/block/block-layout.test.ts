// The stream's layout names against the interface's definition (the generated module).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRingHeader,
  FeatureTableHeader,
  ProjectileTableHeader,
} from "../../../scene/dist/interface.js";
import { TABLE_HEADER_BYTES, wordIndices } from "./block-layout.ts";

test("a record's offsets become word indices, without its size", () => {
  assert.deepEqual(wordIndices({ a: 0, b: 4, c: 12, bytes: 16 }), { a: 0, b: 1, c: 3 });
});

test("the projectile table, the event ring and the feature table have headers of one size", () => {
  for (const header of [ProjectileTableHeader, EventRingHeader, FeatureTableHeader])
    assert.equal(header.bytes, TABLE_HEADER_BYTES);
});
