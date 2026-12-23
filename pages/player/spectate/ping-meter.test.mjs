import assert from "node:assert/strict";
import { test } from "node:test";
import { isPing, MAX_PING, PingMeter } from "./ping-meter.mjs";

function told(samples) {
  const pings = [];
  const meter = new PingMeter((ping) => pings.push(ping));
  for (const ms of samples) meter.add(ms);
  return pings;
}

test("the third sample tells the median, as a whole number", () => {
  assert.deepEqual(told([90, 41.6]), []);
  assert.deepEqual(told([90, 41.6, 40]), [42]);
  assert.deepEqual(told([0.2, 0.2, 0.2]), [1]);
});

test("one slow round trip changes nothing", () => {
  assert.deepEqual(told([40, 40, 40, 900, 40]), [40]);
});

test("a small change is not told", () => {
  assert.deepEqual(told([40, 40, 40, 44, 44, 44]), [40]);
  assert.deepEqual(told([200, 200, 200, 215, 215, 215]), [200]);
});

test("a lasting change is told once most recent samples agree", () => {
  assert.deepEqual(told([40, 40, 40, 90, 90, 90]), [40, 90]);
});

test("only a bounded whole number is a ping", () => {
  assert.ok(isPing(1) && isPing(MAX_PING));
  for (const wrong of [0, -5, 1.5, MAX_PING + 1, Number.NaN, "40", null, undefined])
    assert.equal(isPing(wrong), false);
});
