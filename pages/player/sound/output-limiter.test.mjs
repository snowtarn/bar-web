import assert from "node:assert/strict";
import { test } from "node:test";
import { makeupGain, outputLimiter } from "./output-limiter.mjs";
import { fakeContext } from "./tests/testing.mjs";

test("a limiter that takes 10 dB from a full-scale sound adds 6 dB by itself", () => {
  assert.ok(Math.abs(20 * Math.log10(makeupGain(-10, Number.POSITIVE_INFINITY)) - 6) < 1e-9);
});

test("the limiter's own gain is taken back, so quiet sounds stay as they were", () => {
  const context = fakeContext();
  outputLimiter(context);
  assert.ok(Math.abs(context.gains[0].gain.value * makeupGain() - 1) < 1e-9);
});
