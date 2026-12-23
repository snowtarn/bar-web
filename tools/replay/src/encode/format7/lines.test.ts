import assert from "node:assert/strict";
import { test } from "node:test";
import { type Sample, samplesOf } from "./lines.ts";

const course = (length: number, at: (t: number) => number) =>
  Float64Array.from({ length }, (_, t) => at(t));
const frames = (samples: Sample[]) => samples.map((s) => s.t);

/** A course as a player draws it: straight from sample to sample, the last one kept. */
function drawn(samples: Sample[], length: number): number[] {
  return Array.from({ length }, (_, t) => {
    const from = samples.findLast((s) => s.t <= t) as Sample;
    const to = samples.find((s) => s.t > t) ?? from;
    const part = to === from ? 0 : (t - from.t) / (to.t - from.t);
    const [a, b] = [from.values[0] as number, to.values[0] as number];
    return a + (b - a) * part;
  });
}

test("a steady turn is its first and its last frame", () => {
  assert.deepEqual(frames(samplesOf([course(30, (t) => 3 * t)], [1])), [0, 29]);
});

test("what does not move is one sample", () => {
  assert.deepEqual(frames(samplesOf([course(30, () => 5)], [1])), [0]);
});

test("a swing stays as near as it is asked to", () => {
  const swing = course(100, (t) => 200 * Math.sin(t / 9));
  const samples = samplesOf([swing], [2]);
  assert.ok(samples.length < 40, `${samples.length} samples`);
  drawn(samples, 100).forEach((v, t) => {
    assert.ok(Math.abs(v - (swing[t] as number)) <= 2.5, `frame ${t}`);
  });
});

test("what comes to rest is still from its first frame of rest on", () => {
  const stop = course(40, (t) => Math.min(t, 20) * 1.3);
  const rest = drawn(samplesOf([stop], [4]), 40).slice(20);
  assert.deepEqual([...new Set(rest)], [26]);
});
