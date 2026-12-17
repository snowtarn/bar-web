import assert from "node:assert/strict";
import { test } from "node:test";
import {
  angle16,
  FLOAT_BITS,
  floatSteps,
  fraction16,
  LOSSLESS,
  quantisationOf,
  quantisationWords,
  residual,
  signed16,
  unresidual,
} from "./quantise.ts";

const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;
const float = (b: number) => new Float32Array(Uint32Array.of(b).buffer)[0] as number;
const back = (q: ReturnType<typeof floatSteps>, v: number) => q.fromInt(q.toInt(v));

test("a float in steps comes back within half a step", () => {
  const q = floatSteps(16);
  assert.equal(q.toInt(bits(8.5)), 136);
  assert.ok(Math.abs(float(back(q, bits(8.51))) - 8.51) <= 1 / 32);
});

test("a float's bits come back exactly, and their differences wrap at 2^32", () => {
  for (const x of [0, -0.5, 3.25e7, Number.NaN]) assert.equal(back(FLOAT_BITS, bits(x)), bits(x));
  const a = FLOAT_BITS.toInt(bits(-1));
  const b = FLOAT_BITS.toInt(bits(1));
  assert.equal(unresidual(FLOAT_BITS, b, residual(FLOAT_BITS, a, b)), a);
});

test("16-bit values with bits dropped come back within half a step, clamped", () => {
  assert.equal(back(signed16(0), 0x8000), 0x8000); // -32768 exactly when nothing is dropped
  assert.equal(back(signed16(4), 32767), 32767);
  assert.equal(back(signed16(4), 1000), 1008);
  assert.equal(back(fraction16(6), 0), 0);
  assert.equal(back(fraction16(6), 1), 64);
  assert.equal(back(fraction16(6), 0xffff), 0xffff);
});

test("angles wrap around a turn", () => {
  const q = angle16(2);
  assert.equal(residual(q, q.toInt(10), q.toInt(65530)), 4);
  assert.equal(q.fromInt(unresidual(q, q.toInt(65530), 4)), 12);
  assert.equal(back(angle16(0), 0xfffe), 0xfffe);
});

test("a quantisation goes into a chunk's header and back", () => {
  const q = {
    ...LOSSLESS,
    positionScale: 16,
    orientationDrop: 4,
    deadZone: { ...LOSSLESS.deadZone, position: 2 },
  };
  assert.deepEqual(quantisationOf(quantisationWords(q)), q);
});

test("a wrapping residual is the difference brought into [-2^(bits-1), 2^(bits-1))", () => {
  for (const bits of [8, 13, 16]) {
    const q = { bits, wraps: true, toInt: (v: number) => v, fromInt: (v: number) => v };
    const turn = 2 ** bits;
    for (const [value, predicted] of [
      [0, 0],
      [5, turn - 3],
      [turn - 1, 0],
      [3, 2 ** 31 + 7],
      [turn / 2, 0],
      [0, turn / 2],
      [-(2 ** 31), 2 ** 31 - 1],
    ] as const) {
      const r = residual(q, value, predicted);
      assert.ok(r >= -turn / 2 && r < turn / 2, `${bits}: ${value} - ${predicted} -> ${r}`);
      assert.equal((((r - (value - predicted)) % turn) + turn) % turn, 0);
    }
  }
});
