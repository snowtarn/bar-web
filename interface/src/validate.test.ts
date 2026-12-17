import assert from "node:assert/strict";
import { test } from "node:test";
import { definition } from "./definition/index.ts";
import { layOut } from "./layout.ts";
import { constant, flags, record, region, u32 } from "./schema.ts";
import { blockSample, definitionOf } from "./tests/definitions.ts";
import { problems } from "./validate.ts";

test("the render interface's definition is consistent and lays out", () => {
  assert.deepEqual(problems(definition), []);
  assert.equal(layOut(definition).get("Header")?.record.bytes, 256);
});

test("a name used twice is a problem", () => {
  const twice = definitionOf(constant("A", "u32", 1), constant("A", "u32", 2));
  assert.deepEqual(problems(twice), [
    "TypeScript name A is used twice",
    "C++ name A is used twice",
  ]);
});

test("a flags field must name a set of bits", () => {
  const values = flags("Kinds", "KIND_", "u32", "", [["None", 0]]);
  const r = record("R", 8, "", [
    u32("a", "", { flags: "Missing" }),
    u32("b", "", { flags: "Kinds" }),
  ]);
  assert.deepEqual(problems(definitionOf(values, r)), [
    "R.a: no flag set Missing",
    "R.b: Kinds is not a set of bits",
  ]);
});

test("a block's regions are consistent", () => {
  assert.deepEqual(problems(blockSample()), []);
});

test("a region must be made of what exists, and the header's offsets must name regions", () => {
  const definition = blockSample();
  definition.regions = [
    region("table", "", { head: "Missing", element: "Item", count: ["nothing"] }),
    region("table", "", { head: "Item", recording: "sequence" }),
  ];
  assert.deepEqual(problems(definition), [
    "region table is defined twice",
    "region table: no record Missing",
    "region table: no constant or dimension nothing",
    "region table: copied by its sequence: its head needs sequence, count, recordBytes, recordsOffset",
    "Header.ringOffset names no region",
  ]);
});
