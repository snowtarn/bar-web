import assert from "node:assert/strict";
import { test } from "node:test";
import { bc1Brightness, mapTone, warmth } from "./map-tone.ts";

const EVEN = 0.1;
const everywhere = () => true;

// A BC1 level of one block per colour pair (RGB565).
function level(...pairs: [number, number][]): Uint8Array {
  const view = new DataView(new ArrayBuffer(pairs.length * 8));
  pairs.forEach(([a, b], i) => {
    view.setUint16(i * 8, a, true);
    view.setUint16(i * 8 + 2, b, true);
  });
  return new Uint8Array(view.buffer);
}

test("a dark map is lifted, a bright one stays", () => {
  assert.ok(mapTone(0.2, EVEN, 0).lift > 1.3);
  assert.equal(mapTone(0.7, EVEN, 0).lift, 1);
});

test("an even map gets more contrast than a varied one", () => {
  assert.ok(mapTone(0.3, 0.1, 0).contrast > mapTone(0.3, 0.45, 0).contrast);
});

test("the brightness is the mean of the blocks that count", () => {
  const data = level([0xffff, 0xffff], [0, 0], [0, 0], [0, 0]);
  assert.ok(Math.abs(bc1Brightness(data, 2, everywhere).mean - 0.25) < 1e-6);
  const corner = bc1Brightness(data, 2, (u, v) => u < 0.5 && v < 0.5);
  assert.ok(Math.abs(corner.mean - 1) < 1e-6);
  assert.ok(corner.spread < 1e-3);
});

test("a map with nothing that counts has no brightness", () => {
  assert.deepEqual(
    bc1Brightness(level([0xffff, 0]), 1, () => false),
    { mean: 0, spread: 0, warm: 0 },
  );
});

test("red desert is warm, grey rock and grass are not", () => {
  assert.equal(warmth(0.58, 0.33), 1);
  assert.equal(warmth(0.49, 0.48), 0);
  assert.equal(warmth(0.29, 0.33), 0);
});

test("the warmth is that of the blocks' mean colour", () => {
  const RED = 0xf800;
  const GREEN = 0x07e0;
  assert.equal(bc1Brightness(level([RED, RED]), 1, everywhere).warm, 1);
  assert.equal(bc1Brightness(level([RED, GREEN]), 1, everywhere).warm, 0);
});

test("a dark red map is lifted less than a dark grey one", () => {
  assert.ok(mapTone(0.2, EVEN, 1).lift < mapTone(0.2, EVEN, 0).lift);
});

test("a bright red map gets less light, a bright grey or white one and a dark red one do not", () => {
  assert.ok(mapTone(0.6, EVEN, 1).exposure < 0.7);
  assert.equal(mapTone(0.6, EVEN, 0).exposure, 1);
  assert.equal(mapTone(0.2, EVEN, 1).exposure, 1);
});
