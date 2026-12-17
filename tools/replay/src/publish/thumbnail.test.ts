import assert from "node:assert/strict";
import { test } from "node:test";
import { thumbnailSize } from "./thumbnail.ts";

test("the longer side is 256 pixels, the proportions are the map's", () => {
  assert.deepEqual(thumbnailSize(16384, 8192), { width: 256, height: 128 });
  assert.deepEqual(thumbnailSize(8192, 8192), { width: 256, height: 256 });
});
