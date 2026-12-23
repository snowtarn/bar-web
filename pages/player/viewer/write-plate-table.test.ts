import assert from "node:assert/strict";
import { test } from "node:test";
import { plateOf, tableModule } from "./write-plate-table.ts";

const unit = (used: boolean, more = "") => `return { armfus = { customparams = {
  buildinggrounddecalsizex = 8,
  buildinggrounddecalsizey = 7.4,
  buildinggrounddecaltype = "decals/armfus_aoplane.dds",
  usebuildinggrounddecal = ${used},
  ${more}
} } }`;

test("a building's plate is its texture and its sizes in elmos", () => {
  assert.deepEqual(plateOf(unit(true)), ["armfus", 128, 118.4]);
  assert.deepEqual(plateOf(unit(true, "buildinggrounddecalalpha = 0.5,")), [
    "armfus",
    128,
    118.4,
    0.5,
  ]);
});

test("a building whose picture is not in the atlas has the nearest one's, as large as its file says", () => {
  const own = (name: string) => `return { ${name} = { customparams = {
    usebuildinggrounddecal = true,
    buildinggrounddecaltype = "decals/${name}_15_12.5_aoplane.png",
  } } }`;
  assert.deepEqual(plateOf(own("leggant")), ["leggatet3", 240, 200]);
  assert.equal(plateOf(own("unknown")), null);
});

test("a unit that uses none, or names none, has no plate", () => {
  assert.equal(plateOf(unit(false)), null);
  assert.equal(plateOf("return { armpw = {} }"), null);
});

test("the module names the commit and has one line a building", () => {
  const text = tableModule([["armfus", ["armfus", 128, 128]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}armfus: \["armfus", 128, 128\],$/m);
});
