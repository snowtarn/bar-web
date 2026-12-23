import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { RefractionGl } from "./refraction.ts";

test("a copy is taken out of the framebuffer drawn into, which is bound again after it", () => {
  const { gl, calls } = fakeGl();
  const refraction = new RefractionGl(gl);
  const drawnInto = gl.createFramebuffer();
  refraction.take(drawnInto, 8, 4);
  const binds = argsOf(calls, "bindFramebuffer");
  assert.deepEqual(argsOf(calls, "blitFramebuffer")[0]?.slice(0, 4), [0, 0, 8, 4]);
  assert.deepEqual(binds.at(-3), ["READ_FRAMEBUFFER", drawnInto]);
  assert.deepEqual(binds.at(-1), ["FRAMEBUFFER", drawnInto]);
});

test("the copy's texture is made again only when the size changes", () => {
  const { gl, calls } = fakeGl();
  const refraction = new RefractionGl(gl);
  for (const width of [8, 8, 16]) refraction.take(null, width, 4);
  assert.deepEqual(
    argsOf(calls, "texStorage2D").map((a) => a[3]),
    [8, 16],
  );
  assert.equal(refraction.bytes, 16 * 4 * 4);
});
