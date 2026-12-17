import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDds } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { fileLevels, MAX_SIDE } from "./sources.ts";

// A DXT1 DDS of one level: `width` x 4 texels, 8 bytes a block.
const dds = (width: number) =>
  buildDds({ width, height: 4, format: "DXT1", dataBytes: (width / 4) * 8 });

test("a DDS level the pages load is a level of the texture", () => {
  assert.equal(fileLevels(dds(MAX_SIDE), "maps/a.dds", "specular").length, 1);
});

test("a DDS with only a level above what the pages load has no level", () => {
  assert.deepEqual(fileLevels(dds(MAX_SIDE + 4), "maps/a.dds", "specular"), []);
});
