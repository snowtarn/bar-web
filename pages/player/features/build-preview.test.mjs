import assert from "node:assert/strict";
import { test } from "node:test";
import { ghostsOf } from "./build-preview.mjs";

const placement = {
  def: 7,
  builds: [
    { x: 100, y: 5, z: 200, facing: 1, test: 3 },
    { x: 140, y: 6, z: 200, facing: 1, test: 0 },
  ],
};

test("each place the engine answered is a ghost of the building, in the player's colour", () => {
  const [first] = ghostsOf(placement, 2);
  assert.deepEqual(first, { def: 7, x: 100, y: 5, z: 200, facing: 1, blocked: false, team: 2 });
});

test("a place the engine does not allow is a blocked ghost", () => {
  assert.deepEqual(
    ghostsOf(placement, 0).map((g) => g.blocked),
    [false, true],
  );
});
