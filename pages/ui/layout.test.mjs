import assert from "node:assert/strict";
import { test } from "node:test";
import { isPortrait, layoutOf, minimapPlace, openAtStart } from "./layout.mjs";

test("a touch screen with a short side under 500 px is a phone, either way round", () => {
  assert.equal(layoutOf({ width: 844, height: 390, coarse: true }), "phone");
  assert.equal(layoutOf({ width: 390, height: 844, coarse: true }), "phone");
});

test("a tablet and a laptop get the laptop layout, a big monitor the large one", () => {
  assert.equal(layoutOf({ width: 1180, height: 820, coarse: true }), "laptop");
  assert.equal(layoutOf({ width: 1440, height: 900, coarse: false }), "laptop");
  assert.equal(layoutOf({ width: 2560, height: 1440, coarse: false }), "large");
});

test("a small mouse window is not a phone", () => {
  assert.equal(layoutOf({ width: 600, height: 400, coarse: false }), "laptop");
});

test("the player overview and the minimap start open, except the overview on an upright phone, the chat closed", () => {
  const open = { minimap: true, players: true, unit: true, chat: false };
  for (const layout of ["phone", "laptop", "large"]) assert.deepEqual(openAtStart(layout), open);
  assert.deepEqual(openAtStart("laptop", { portrait: true }), open);
  assert.deepEqual(openAtStart("phone", { portrait: true }), { ...open, players: false });
  assert.deepEqual(openAtStart("laptop", { width: 480 }), { ...open, players: false });
});

test("taller than wide is portrait", () => {
  assert.equal(isPortrait({ width: 390, height: 844 }), true);
  assert.equal(isPortrait({ width: 844, height: 390 }), false);
});

test("the minimap sits flush in the corner, smaller on a phone and never over 42 % of its height", () => {
  assert.deepEqual(minimapPlace("phone", { height: 390 }), { x: 8, y: 8, size: 164 });
  assert.deepEqual(minimapPlace("phone", { height: 600 }), { x: 8, y: 8, size: 200 });
  assert.deepEqual(minimapPlace("laptop", { height: 900 }), { x: 8, y: 8, size: 280 });
});

test("the minimap is smaller still on an upright phone, as it is on a laptop held upright", () => {
  assert.deepEqual(minimapPlace("phone", { height: 844, portrait: true }), {
    x: 8,
    y: 8,
    size: 132,
  });
  assert.deepEqual(minimapPlace("laptop", { height: 900, portrait: true }), {
    x: 8,
    y: 8,
    size: 280,
  });
});
