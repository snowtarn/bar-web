import assert from "node:assert/strict";
import { test } from "node:test";
import { inFrustum, listenerOf, phoneAway, preloadSet } from "./mount-sound.mjs";

// A view-projection that maps x and y straight to clip space, w = 1 (column-major).
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

test("a point is in view when its clip x and y are within w", () => {
  assert.equal(inFrustum(IDENTITY, [0.5, -0.5, 0]), true);
  assert.equal(inFrustum(IDENTITY, [1.5, 0, 0]), false);
});

test("the most played sounds are fetched first", () => {
  const list = {
    files: [
      { path: "sounds/a.wav", group: "sounds", plays: 3 },
      { path: "objects3d/x.s3o", group: "models" },
      { path: "sounds/b.wav", group: "sounds", plays: 9 },
      { path: "sounds/c.wav", group: "sounds", plays: 1 },
    ],
  };
  assert.deepEqual(preloadSet(list, 2), ["sounds/b.wav", "sounds/a.wav"]);
});

test("the listener's height is the camera's above what it looks at", () => {
  const camera = { eye: [0, 900, 0], target: [0, 100, 0], distance: 800 };
  assert.equal(listenerOf(camera).height, 800);
});

test("only a phone's hidden page is away", () => {
  const page = (hidden, coarse) => ({
    document: { hidden },
    matchMedia: () => ({ matches: coarse }),
  });
  assert.equal(phoneAway(page(true, true)), true);
  assert.equal(phoneAway(page(false, true)), false);
  assert.equal(phoneAway(page(true, false)), false);
});
