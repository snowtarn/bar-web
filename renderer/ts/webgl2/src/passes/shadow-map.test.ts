import assert from "node:assert/strict";
import { test } from "node:test";
import { SHADOW_TILE } from "../../../scene/dist/index.js";
import { unmade } from "../backend/program.ts";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { ShadowMapGl } from "./shadow-map.ts";
import { SHADOW_RANGE_PROGRAMS } from "./shadow-range.ts";

const { shadowTiles, shadowRange } = SHADOW_RANGE_PROGRAMS;
const shadowMap = (gl: WebGL2RenderingContext) =>
  new ShadowMapGl(gl, { shadowTiles: unmade(shadowTiles), shadowRange: unmade(shadowRange) });

const sides = (calls: Parameters<typeof argsOf>[0], format = "DEPTH_COMPONENT16") =>
  argsOf(calls, "texStorage2D")
    .filter((args) => args[2] === format)
    .map((args) => args[3]);

test("one texel is bound while no shadow map is drawn", () => {
  const { gl, calls } = fakeGl();
  shadowMap(gl).fit(0, false);
  assert.deepEqual(sides(calls), [1]);
});

test("the texture is made again only when its size changes", () => {
  const { gl, calls } = fakeGl();
  const map = shadowMap(gl);
  for (const size of [2048, 2048, 1024]) map.fit(size, false);
  assert.deepEqual(sides(calls), [1, 2048, 1024]);
  assert.equal(argsOf(calls, "deleteTexture").length, 2);
});

test("the depths around each place are kept only for soft edges, a texel a tile", () => {
  const { gl, calls } = fakeGl();
  const map = shadowMap(gl);
  map.fit(4096, false);
  assert.deepEqual(sides(calls, "RG16UI"), [1, 1]);
  map.fit(4096, true);
  assert.deepEqual(sides(calls, "RG16UI"), [1, 1, 4096 / SHADOW_TILE, 4096 / SHADOW_TILE]);
});
