import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceOf } from "./overlays.mjs";

const screen = (width, height, coarse) => ({
  innerWidth: width,
  innerHeight: height,
  matchMedia: () => ({ matches: coarse }),
});

test("a small touch screen is a phone", () => {
  assert.equal(deviceOf(screen(844, 390, true)), "phone");
});

test("a laptop or a large screen is a desktop", () => {
  assert.equal(deviceOf(screen(1440, 900, false)), "desktop");
  assert.equal(deviceOf(screen(2560, 1440, false)), "desktop");
});
