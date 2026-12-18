import assert from "node:assert/strict";
import { test } from "node:test";
import { gameWebGl2 } from "./webgl2-context.mjs";

const canvas = (gl) => ({ getContext: () => gl });

test("the context is given", () => {
  const gl = { kind: "webgl2" };
  assert.equal(gameWebGl2(canvas(gl)), gl);
});

test("a refused context says so", () => {
  assert.throws(() => gameWebGl2(canvas(null)), /refused it when the game was ready/);
});
