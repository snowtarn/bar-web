import assert from "node:assert/strict";
import { test } from "node:test";
import { noiseVolume } from "./noise-volume.ts";

const SIDE = 16;
const channel = (k: number) => [...noiseVolume(SIDE)].filter((_, i) => i % 4 === k);
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

test("each texel has four numbers, spread evenly from 0 to 255", () => {
  for (const k of [0, 1, 2, 3]) {
    const values = channel(k);
    assert.equal(values.length, SIDE ** 3);
    assert.ok(Math.abs(mean(values) - 127.5) < 5);
    assert.ok(new Set(values).size > 250);
  }
});

test("neighbours and the four numbers of a texel have nothing to do with each other", () => {
  const off = (a: number[], b: number[]) =>
    mean(a.map((v, i) => (v - 127.5) * ((b[i] as number) - 127.5)));
  const [first, second] = [channel(0), channel(1)];
  const along = [...first.slice(1), first[0] as number];
  const variance = off(first, first);
  assert.ok(Math.abs(off(first, second)) < 0.05 * variance);
  assert.ok(Math.abs(off(first, along)) < 0.05 * variance);
});
