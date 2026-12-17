import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeFade } from "./fade.ts";

test("a smooth fade has many levels and small steps; a stepped one jumps", () => {
  const smooth = Array.from({ length: 61 }, (_, i): [number, number] => [i * 16, 1 - i / 60]);
  const stepped = Array.from({ length: 61 }, (_, i): [number, number] => [
    i * 16,
    1 - Math.floor(i / 15) / 4,
  ]);
  assert.ok(judgeFade(smooth).levels > 40 && judgeFade(smooth).largestStep < 0.05);
  assert.equal(judgeFade(stepped).largestStep, 0.25);
});
