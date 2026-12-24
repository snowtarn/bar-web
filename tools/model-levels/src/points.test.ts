import assert from "node:assert/strict";
import { test } from "node:test";
import { verticesAtPoints } from "./points.ts";

// A triangle in the piece `piece`, its corners at x = 0, 1 and 5.
function triangleIn(piece: number): Float32Array {
  const corners = [0, 1, 5].map((x) => [x, x, 0, 0, 0, 1, 0, 0, 0]);
  const vertices = Float32Array.from(corners.flat());
  for (const at of [8, 17, 26]) new Uint32Array(vertices.buffer)[at] = piece;
  return vertices;
}

test("the vertex nearest to a piece without triangles is its point's", () => {
  // the gun, moved up by 10, holds the triangle, and its mouth is 4 to the side of it
  const mesh = {
    vertices: triangleIn(1),
    indices: Uint32Array.of(0, 1, 2),
    parents: Int32Array.of(-1, 0, 1),
    offsets: Float32Array.of(0, 0, 0, 0, 10, 0, 4, 4, 0),
  };
  const points = verticesAtPoints(mesh);
  assert.ok(points.has(2)); // the mouth's
  assert.ok(points.has(0)); // the root's, which is empty too
  assert.equal(points.size, 2);
});
