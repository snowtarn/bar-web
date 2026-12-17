import assert from "node:assert/strict";
import { test } from "node:test";
import { beginMarker, bitsText, emitDoc, REGIONS, sizeText, typeText } from "./emit-doc.ts";
import { char, f32, flags, u8, u32 } from "./schema.ts";
import { blockSample, sample } from "./tests/definitions.ts";

const marked = (name: string) =>
  `Before.\n${beginMarker(name)}\nold table\n<!-- end generated -->\nAfter.`;

test("types read as the tables write them", () => {
  assert.equal(typeText(u32("a"), []), "u32");
  assert.equal(typeText(f32("x, y, z"), []), "f32 ×3");
  assert.equal(typeText(u8("p", "", { count: 4 }), [4]), "u8 ×4");
  assert.equal(typeText(char("s", 48, "", { count: 2 }), [2, 48]), "char[48] ×2");
});

test("a flag set reads as its bits", () => {
  const set = flags("F", "F_", "u32", "", [
    ["Present", 1],
    ["ModelKnown", 2, "filled in"],
  ]);
  assert.equal(bitsText(set), "bit 0 `PRESENT`; bit 1 `MODEL_KNOWN`: filled in");
});

test("a marked table is made again; the text around it is kept", () => {
  const doc = emitDoc(sample(), marked("Sample"));
  assert.match(doc, /^Before\.\n<!-- generated: Sample/);
  assert.match(doc, /\| 7 \| u8 \| flags \| bit 0 `LIVE`: it lives; bit 1 `GONE`: it is gone \|/);
  assert.match(doc, /\| 8 \| f32 ×2 \| x, y \| where \|/);
  assert.match(doc, /\| 28 \| \| reserved \| \|\n<!-- end generated -->\nAfter\.$/);
  assert.doesNotMatch(doc, /old table/);
});

test("a record without a table, or a table of no record, is refused", () => {
  assert.throws(() => emitDoc(sample(), "nothing marked"), /no table for Sample/);
  assert.throws(() => emitDoc(sample(), marked("Other")), /marks Other, which is not a record/);
});

test("a region's bytes read as its head, elements and copies", () => {
  const [table, ring] = blockSample().regions.map(sizeText);
  assert.equal(table, "TableHeader + items × Item");
  assert.equal(ring, "COPIES × (3 × u8), each aligned");
});

test("the regions' table names each region's header field and how a recording copies it", () => {
  const records = ["Header", "TableHeader", "Item"].map(
    (name) => `${beginMarker(name)}\n<!-- end generated -->`,
  );
  const doc = emitDoc(blockSample(), [...records, marked(REGIONS)].join("\n"));
  assert.match(
    doc,
    /\| table \| `tableOffset` \| TableHeader \+ items × Item \| yes \| a table: whole/,
  );
  assert.match(doc, /\| ring \| `ringOffset` \| COPIES × \(3 × u8\), each aligned \| no \| \|/);
});
