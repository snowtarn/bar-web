import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { ShadowMapGl } from "./shadow-map.ts";

const sides = (calls: Parameters<typeof argsOf>[0]) =>
  argsOf(calls, "texStorage2D").map((args) => args[3]);

test("one texel is bound while no shadow map is drawn", () => {
  const { gl, calls } = fakeGl();
  new ShadowMapGl(gl).fit(0);
  assert.deepEqual(sides(calls), [1]);
});

test("the texture is made again only when its size changes", () => {
  const { gl, calls } = fakeGl();
  const map = new ShadowMapGl(gl);
  for (const size of [2048, 2048, 1024]) map.fit(size);
  assert.deepEqual(sides(calls), [1, 2048, 1024]);
  assert.equal(argsOf(calls, "deleteTexture").length, 2);
});
