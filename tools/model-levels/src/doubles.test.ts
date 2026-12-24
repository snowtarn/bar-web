import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVEL_VERTEX_WORDS } from "../../../renderer/ts/assets/src/level-file.ts";
import { withoutDoubles } from "./doubles.ts";

// The corners 0, 1, 2 of a triangle, again as 3, 4, 5, and as 6, 7, 8 in another piece.
function corners(): Float32Array {
  const vertices = new Float32Array(9 * LEVEL_VERTEX_WORDS);
  const pieceAt = new Uint32Array(vertices.buffer);
  for (let i = 0; i < 9; i++) {
    vertices.set([i % 3, i % 3 === 1 ? 1 : 0, 0], i * LEVEL_VERTEX_WORDS);
    pieceAt[i * LEVEL_VERTEX_WORDS + 8] = i < 6 ? 0 : 1;
  }
  return vertices;
}

const left = (...indices: number[]) => [
  ...withoutDoubles({ vertices: corners(), indices: Uint32Array.from(indices) }),
];

test("the second of two equal triangles goes, whichever corner it begins with", () => {
  assert.deepEqual(left(0, 1, 2, 4, 5, 3), [0, 1, 2]);
});

test("a triangle's back and the same one of another piece stay", () => {
  assert.deepEqual(left(0, 1, 2, 5, 4, 3), [0, 1, 2, 5, 4, 3]);
  assert.deepEqual(left(0, 1, 2, 6, 7, 8), [0, 1, 2, 6, 7, 8]);
});
