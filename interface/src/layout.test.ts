import assert from "node:assert/strict";
import { test } from "node:test";
import { byName, layOut } from "./layout.ts";
import { embed, record, u8, u16, u32 } from "./schema.ts";
import { definitionOf, sample } from "./tests/definitions.ts";

function offsets(name: string, definition = sample()): Record<string, number> {
  const laid = layOut(definition).get(name);
  return Object.fromEntries((laid?.fields ?? []).map((p) => [p.name, p.offset]));
}

test("fields follow each other; a group has one offset per name; counts may name constants", () => {
  assert.deepEqual(offsets("Sample"), {
    id: 0,
    kind: 4,
    team: 6,
    flags: 7,
    x: 8,
    y: 12,
    slots: 16,
    name: 20,
    reserved: 28,
  });
});

test("an embedded record takes its size and alignment", () => {
  const inner = record("Inner", 4, "", [u16("a"), u16("b")]);
  const outer = record("Outer", 12, "", [u32("n"), embed("Inner", "items", "", { count: 2 })]);
  assert.deepEqual(offsets("Outer", definitionOf(inner, outer)), { n: 0, items: 4 });
});

test("implicit padding is refused", () => {
  const padded = record("Padded", 8, "", [u8("a"), u32("b"), u8("c"), u8("d"), u8("e")]);
  assert.throws(() => layOut(definitionOf(padded)), /Padded\.b: 3 bytes of padding/);
});

test("fields that do not fill the declared size are refused", () => {
  const short = record("Short", 8, "", [u32("a")]);
  assert.throws(() => layOut(definitionOf(short)), /Short: fields fill 4 bytes, declared 8/);
});

test("an unknown constant or record is refused", () => {
  const counted = record("Counted", 4, "", [u8("a", "", { count: "MISSING" })]);
  assert.throws(() => layOut(definitionOf(counted)), /unknown constant MISSING/);
  const embedded = record("Embedded", 4, "", [embed("Missing", "a")]);
  assert.throws(() => layOut(definitionOf(embedded)), /unknown type Missing/);
});

test("byName finds the items of one kind by name", () => {
  const items = sample().items;
  assert.deepEqual([...byName(items, "constant").keys()], ["SLOTS"]);
  assert.deepEqual([...byName(items, "flags").keys()], ["SampleFlags"]);
  assert.deepEqual([...byName(items, "record").keys()], ["Sample"]);
});
