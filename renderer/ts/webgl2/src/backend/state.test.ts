import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { applyState, STATES } from "./state.ts";

test("a blended state enables blending with its factors, depth and culling as given", () => {
  const { gl, calls } = fakeGl();
  applyState(gl, STATES.glow);
  assert.deepEqual(argsOf(calls, "enable"), [["BLEND"]]);
  assert.deepEqual(argsOf(calls, "blendFuncSeparate"), [[1, 0x303, 1, 0x303]]);
  assert.deepEqual(argsOf(calls, "depthMask"), [[false]]);
  assert.deepEqual(argsOf(calls, "disable"), [["CULL_FACE"]]);
});

test("models cull back faces, counter-clockwise in front, and write depth unblended", () => {
  const { gl, calls } = fakeGl();
  applyState(gl, STATES.models);
  assert.deepEqual(argsOf(calls, "disable"), [["BLEND"]]);
  assert.deepEqual(argsOf(calls, "enable"), [["CULL_FACE"]]);
  assert.deepEqual(argsOf(calls, "frontFace"), [["CCW"]]);
  assert.deepEqual(argsOf(calls, "depthMask"), [[true]]);
});

test("overlays ignore depth; rings and shadows test less-or-equal; shadows keep the alpha", () => {
  assert.equal(STATES.overlay.depthFunc, 0x207);
  assert.equal(STATES.rings.depthFunc, 0x203);
  assert.deepEqual(STATES.shadows.blend?.slice(2), [0, 1]);
});

test("water blends a premultiplied colour, as shots do, without writing depth", () => {
  assert.deepEqual(STATES.water.blend, STATES.glow.blend);
  assert.equal(STATES.water.depthWrite, false);
});
