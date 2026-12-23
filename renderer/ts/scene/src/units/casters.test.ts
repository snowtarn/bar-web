import assert from "node:assert/strict";
import { test } from "node:test";
import { shadowSun } from "../frame/shadow-view.ts";
import { Casters } from "./casters.ts";

const FLAT = { heights: new Float32Array(4), width: 2, height: 2, squareSize: 8 };
const SUN = shadowSun(-Math.SQRT1_2, Math.SQRT1_2, 0); // shadows fall towards +x, as far as high
// A frustum that is everything beyond x = 100.
const PLANES = Float32Array.from([1, 0, 0, -100, ...new Array(5).fill([0, 0, 0, 1]).flat()]);

function casters(on = true): Casters {
  const c = new Casters(FLAT);
  c.follow(on ? SUN : null);
  return c;
}

test("an aircraft beside the picture casts into it when its shadow falls there", () => {
  assert.equal(casters().castsInto(PLANES, 0, 150, 0, 10), true);
  assert.equal(casters().castsInto(PLANES, 0, 20, 0, 10), false);
});

test("nothing casts while no shadows are drawn", () => {
  assert.equal(casters(false).castsInto(PLANES, 0, 150, 0, 10), false);
});
