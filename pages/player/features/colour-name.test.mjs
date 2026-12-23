import assert from "node:assert/strict";
import { test } from "node:test";
import { colourName } from "./colour-name.mjs";

const named = (hex) => colourName([16, 8, 0].map((shift) => ((hex >> shift) & 255) / 255));

test("team colours have the names a person gives them", () => {
  assert.equal(named(0x004dff), "blue");
  assert.equal(named(0xff1005), "red");
  assert.equal(named(0x0ce818), "green");
  assert.equal(named(0xffd70d), "yellow");
  assert.equal(named(0xff7d20), "orange");
  assert.equal(named(0xff6fb0), "pink");
  assert.equal(named(0x8f3dff), "purple");
});

test("a colour near grey has no name", () => {
  assert.equal(named(0xffffff), null);
  assert.equal(named(0x808890), null);
  assert.equal(named(0x000010), null);
});
