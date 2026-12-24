import assert from "node:assert/strict";
import { test } from "node:test";
import { matterPart } from "./matter-parts.ts";

const MAP = { width: 2049, height: 1025 };

test("a change of the ground's shape reaches the texels around it", () => {
  const texels = { width: 1024, height: 512 };
  assert.deepEqual(matterPart({ x1: 100, z1: 40, x2: 110, z2: 40 }, MAP, texels), [49, 19, 7, 2]);
});

test("a change at the map's edges stays in the picture", () => {
  const texels = { width: 1024, height: 512 };
  assert.deepEqual(
    matterPart({ x1: 0, z1: 0, x2: 2048, z2: 1024 }, MAP, texels),
    [0, 0, 1024, 512],
  );
});
