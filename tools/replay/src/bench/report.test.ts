import assert from "node:assert/strict";
import { test } from "node:test";
import type { Played } from "./play.ts";
import { runLine, summary } from "./report.ts";

const played = (engine: number, meanMs: number): Played => ({
  engine,
  load: 1.5,
  figures: { framesPerSecond: 1000 / meanMs, meanMs, medianMs: meanMs, p95Ms: meanMs, units: 9 },
});

test("a run's line has its speed, its time a frame and the load", () => {
  assert.equal(
    runLine(played(0, 20)),
    "engine 1: 50.0 frames/s, 20.00 ms a frame (median 20.00, 95 % under 20.00), up to 9 units, load 1.5",
  );
});

test("one engine is summed up with its spread", () => {
  assert.deepEqual(summary([played(0, 20), played(0, 25)]), [
    "engine 1: 45.0 ± 7.1 (40.0 to 50.0) frames/s, 22.50 ± 3.54 (20.00 to 25.00) ms a frame",
  ]);
});

test("a second engine is compared, and a difference within the noise is called so", () => {
  const clear = summary([played(0, 20), played(1, 22), played(0, 20), played(1, 22)]);
  assert.equal(clear.at(-1), "engine 2 against 1: +10.0 ± 0.0 % time a frame");
  const noisy = summary([played(0, 20), played(1, 18), played(0, 20), played(1, 22)]);
  assert.match(noisy.at(-1) as string, /within the noise$/);
});

test("one run each tells no difference", () => {
  assert.equal(summary([played(0, 20), played(1, 22)]).length, 2);
});
