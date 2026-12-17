import assert from "node:assert/strict";
import { test } from "node:test";
import { emitRegions } from "./emit-regions.ts";
import { blockSample } from "./tests/definitions.ts";

const header = emitRegions(blockSample());

test("the dimensions are a struct of the block's sizes", () => {
  assert.match(
    header,
    /struct Dimensions \{\n\tstd::uint32_t items = 0; \/\/ items in the table\n\};/,
  );
});

test("a region begins aligned after the one before it; its size is its head and elements", () => {
  assert.match(header, /\tstd::size_t end = sizeof\(Header\);\n\tr\.table = AlignRegion\(end\);\n/);
  assert.match(
    header,
    /\tend = r\.table \+ sizeof\(TableHeader\) \+ std::size_t\(d\.items\) \* sizeof\(Item\);\n/,
  );
});

test("a packed region follows directly; copies are each aligned", () => {
  assert.match(
    header,
    /\tr\.ringBytes = AlignRegion\(std::size_t\(3\) \* sizeof\(std::uint8_t\)\);\n/,
  );
  assert.match(header, /\tr\.ring = static_cast<std::uint32_t>\(end\);\n/);
  assert.match(
    header,
    /\tend = r\.ring \+ std::size_t\(COPIES\) \* r\.ringBytes;\n\tr\.blockBytes = AlignRegion\(end\);/,
  );
});

test("the header gets the offset of each region it names, and the block's size", () => {
  assert.match(
    header,
    /\th\.tableOffset = r\.table;\n\th\.ringOffset = r\.ring;\n\th\.blockBytes = r\.blockBytes;\n/,
  );
});
