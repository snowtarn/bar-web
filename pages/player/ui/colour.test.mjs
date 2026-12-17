import assert from "node:assert/strict";
import { test } from "node:test";
import { cssColour } from "./colour.mjs";

test("team colours become CSS colours", () => {
  assert.equal(cssColour([1, 0.5, 0]), "rgb(255, 128, 0)");
  assert.equal(cssColour([1, 0.5, 0], 0.25), "rgba(255, 128, 0, 0.25)");
});
