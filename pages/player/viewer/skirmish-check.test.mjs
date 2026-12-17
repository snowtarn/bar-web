import assert from "node:assert/strict";
import { test } from "node:test";
import { towardsMiddle } from "./skirmish-check.mjs";

test("the order check's target is a step towards the map's middle", () => {
  assert.deepEqual(towardsMiddle([1000, 50, 2000], { width: 4000, height: 4000 }), [1400, 2000]);
});
