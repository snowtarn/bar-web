import assert from "node:assert/strict";
import { test } from "node:test";
import { timeLeft, wholeShare } from "./progress.mjs";

test("the bar never goes back from one step to the next", () => {
  const ends = ["download", "load", "record", "encode", "upload"].flatMap((stage) => [
    wholeShare({ stage }),
    wholeShare({ stage, share: 1 }),
  ]);
  assert.deepEqual(
    ends,
    [...ends].sort((a, b) => a - b),
  );
  assert.equal(ends.at(-1), 1);
});

test("the time left comes from the recording's speed, the encoding counted in", () => {
  const left = timeLeft();
  assert.equal(left({ stage: "load" }, 0), null);
  assert.equal(left({ stage: "record", share: 0 }, 1000), null, "no speed yet");
  const seconds = left({ stage: "record", share: 0.5 }, 101_000);
  assert.equal(seconds, 100 + 0.35 * 200);
});

test("the encoding has a speed of its own", () => {
  const left = timeLeft();
  left({ stage: "record", share: 1 }, 0);
  left({ stage: "encode", share: 0 }, 0);
  assert.equal(left({ stage: "encode", share: 0.25 }, 10_000), 30);
});
