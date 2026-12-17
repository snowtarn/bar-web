import assert from "node:assert/strict";
import { test } from "node:test";
import { clipW, lookAt, multiply, perspective } from "./mat4.ts";

// A camera at the origin looking down -z.
function viewProjection(): Float32Array {
  const projection = perspective(new Float32Array(16), Math.PI / 2, 1, 1, 100);
  const view = lookAt(
    new Float32Array(16),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return multiply(new Float32Array(16), projection, view);
}

test("clip w is the distance in front of the camera, negative behind it", () => {
  const m = viewProjection();
  assert.equal(clipW(m, 0, 0, -10), 10);
  assert.ok(clipW(m, 0, 0, 10) < 0);
});
