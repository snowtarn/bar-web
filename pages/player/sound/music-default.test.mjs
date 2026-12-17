import assert from "node:assert/strict";
import { test } from "node:test";
import { musicAllowed } from "./music-default.mjs";

const allowed = (connection, coarse = false) => musicAllowed({ connection, coarse });

test("music starts on with a fast connection, or one the browser does not describe", () => {
  assert.equal(allowed({ effectiveType: "4g", saveData: false }), true);
  assert.equal(allowed(undefined), true);
});

test("music starts off when data is to be saved or the link is slow", () => {
  assert.equal(allowed({ effectiveType: "4g", saveData: true }), false);
  assert.equal(allowed({ effectiveType: "3g" }), false);
  assert.equal(allowed({ effectiveType: "slow-2g" }), false);
});

test("music starts off on a touch screen", () => {
  assert.equal(allowed({ effectiveType: "4g" }, true), false);
});
