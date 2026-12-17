import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { ellipsoidSpan, PickRay } from "./pick-ray.ts";

// The camera at the origin looking along -z, 90 degrees over 200 pixels.
function viewProjection() {
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 0, -1),
    Float32Array.of(0, 1, 0),
  );
  return multiply(mat4(), perspective(mat4(), Math.PI / 2, 1, 1, 100), camera);
}

const IDENTITY = [0, 0, 0, 1];
// A ball of radius 2 centred on the unit's origin.
const BALL = [0, 0, 0, 2, 2, 2];

function rayThrough(x: number, y: number): PickRay {
  const ray = new PickRay();
  assert.ok(ray.through(viewProjection(), x, y, 200, 200));
  return ray;
}

test("the ray through the middle of the view runs along the camera's axis", () => {
  const { direction } = rayThrough(100, 100);
  assert.ok(Math.abs(direction[0] as number) < 1e-6);
  assert.ok((direction[2] as number) < 0);
});

// The ingress and egress t of a ray through the pixel with the unit at `position`, or null.
function span(x: number, position: number[], turn = IDENTITY, box = BALL): number[] | null {
  const out = new Float64Array(2);
  return ellipsoidSpan(rayThrough(x, 100), position, 0, turn, 0, box, 0, out) ? [...out] : null;
}

test("a ray meets a ball in front of it at its near and far surfaces", () => {
  const [near, far] = span(100, [0, 0, -10]) as number[];
  // the near plane is at 1 and the far plane at 100: the surfaces at 8 and 12
  assert.ok(Math.abs((near as number) - 7 / 99) < 1e-4, `near = ${near}`);
  assert.ok(Math.abs((far as number) - 11 / 99) < 1e-4, `far = ${far}`);
});

test("a ray beside the ball misses", () => {
  assert.equal(span(100, [3, 0, -10]), null);
});

test("the ellipsoid follows the unit's turn", () => {
  const flat = [0, 0, 0, 4, 1, 1]; // long along x
  const quarterTurn = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // about y: x becomes z
  const at = (turn: number[], x: number) => span(100 + x * 10, [0, 0, -10], turn, flat);
  assert.ok(at(IDENTITY, 3));
  assert.equal(at(quarterTurn, 3), null);
});
