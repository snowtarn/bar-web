import assert from "node:assert/strict";
import { test } from "node:test";
import { flashOf, groundRadius, noteHits, screenRadius, shieldColour } from "./shields-model.mjs";

test("a full shield is pale, an empty one brown", () => {
  assert.deepEqual(shieldColour(1), [0.99, 0.99, 0.9]);
  assert.deepEqual(shieldColour(0), [0.6, 0.3, 0.09]);
});

test("charge that fell is a hit; charge that rose is not", () => {
  const first = noteHits(new Map(), [{ id: 1, charge: 1 }], 100);
  assert.equal(first.get(1).hitAt, Number.NEGATIVE_INFINITY);
  const hit = noteHits(first, [{ id: 1, charge: 0.8 }], 200);
  assert.equal(hit.get(1).hitAt, 200);
  const regained = noteHits(hit, [{ id: 1, charge: 0.9 }], 300);
  assert.equal(regained.get(1).hitAt, 200);
});

test("a shield that is gone is forgotten", () => {
  const seen = noteHits(new Map(), [{ id: 1, charge: 1 }], 0);
  assert.equal(noteHits(seen, [], 10).size, 0);
});

test("a hit's glow fades out", () => {
  assert.equal(flashOf(0, 0), 1);
  assert.equal(flashOf(0, 300), 0.5);
  assert.equal(flashOf(0, 5000), 0);
});

test("a sphere's radius on the screen is how far its edge reaches from its middle", () => {
  const flat = ([x, , z]) => [x / 2, z / 2];
  assert.ok(Math.abs((screenRadius(flat, [0, 0, 0], 100) ?? 0) - 50) < 1e-9);
  assert.equal(
    screenRadius(() => null, [0, 0, 0], 100),
    null,
  );
});

test("a sphere meets the ground in a smaller circle the higher its middle", () => {
  assert.equal(groundRadius(500, 0), 500);
  assert.equal(groundRadius(500, 300), 400);
  assert.equal(groundRadius(500, 600), 0);
});
