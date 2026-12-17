import assert from "node:assert/strict";
import { test } from "node:test";
import { sizeOf } from "./game-size.ts";

test("a game has a size by its teams", () => {
  const sizes = [
    [1, 1],
    [2, 2],
    [4, 4],
    [4, 3],
    [1, 3],
    [5, 5],
    [5, 1],
    [1, 1, 1],
    [4, 4, 4, 4],
    [1, 0, 1],
  ].map(sizeOf);
  assert.deepEqual(sizes, [
    "1v1",
    "small",
    "small",
    "small",
    "small",
    "large",
    "large",
    "large",
    "large",
    "1v1",
  ]);
});
