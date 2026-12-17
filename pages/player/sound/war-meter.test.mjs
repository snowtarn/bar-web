import assert from "node:assert/strict";
import { test } from "node:test";
import { damagePerSecond, LEVELS, warMeterSeries } from "./war-meter.mjs";

test("damage raises the meter, which loses 4 % a second", () => {
  assert.deepEqual([...warMeterSeries([1000, 0, 0])], [960, 921, 884]);
});

test("damage of 1 or less is not counted", () => {
  assert.deepEqual([...warMeterSeries([1, 0])], [0, 0]);
});

test("the meter is held to three times the high level", () => {
  assert.equal(warMeterSeries([1e9])[0], LEVELS.high * 3);
});

test("after 40 seconds without damage the meter drops to 0", () => {
  const meter = warMeterSeries([1e6, ...new Array(41).fill(0)]);
  assert.ok(meter[39] > 0);
  assert.equal(meter[41], 0);
});

test("the damage per second is summed over the ally teams", () => {
  const stats = {
    damageTaken: [
      [1, 2, 3],
      [10, 20],
    ],
  };
  assert.deepEqual([...damagePerSecond(stats)], [11, 22, 3]);
});
