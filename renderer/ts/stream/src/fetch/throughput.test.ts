import assert from "node:assert/strict";
import { test } from "node:test";
import { Ewma, ThroughputMeter, type Transfer } from "./throughput.ts";

// A transfer of `bytes` whose body took [firstByte, end] ms, asked `latency` ms before.
const transfer = (bytes: number, firstByte: number, end: number, latency = 0): Transfer => ({
  bytes,
  start: firstByte - latency,
  firstByte,
  end,
  cached: false,
});

test("one long transfer gives its rate", () => {
  const meter = new ThroughputMeter();
  meter.add(transfer(1_000_000, 0, 1000));
  assert.equal(Math.round(meter.bytesPerSecond ?? 0), 1_000_000);
});

test("nothing is estimated before half a second of transfers", () => {
  const meter = new ThroughputMeter();
  meter.add(transfer(100_000, 0, 100));
  assert.equal(meter.bytesPerSecond, null);
});

test("the round trip before the first byte is not counted as transfer time", () => {
  const meter = new ThroughputMeter();
  meter.add(transfer(500_000, 600, 1100, 600));
  assert.equal(Math.round(meter.bytesPerSecond ?? 0), 1_000_000);
  assert.equal(meter.latencyMs, 600);
});

test("a small answer tells the round trip, not the speed", () => {
  const meter = new ThroughputMeter();
  meter.add(transfer(5000, 560, 2000, 560));
  assert.equal(meter.bytesPerSecond, null);
  assert.equal(meter.latencyMs, 560);
});

test("answers from the cache are left out", () => {
  const meter = new ThroughputMeter();
  meter.add({ ...transfer(9_000_000, 0, 1000), cached: true });
  assert.equal(meter.total, 0);
  assert.equal(meter.bytesPerSecond, null);
});

test("a drop in speed shows at once; a rise only slowly", () => {
  const meter = new ThroughputMeter();
  for (let s = 0; s < 20; s++) meter.add(transfer(1_000_000, s * 1000, s * 1000 + 1000));
  meter.add(transfer(250_000, 20_000, 21_000));
  const afterDrop = meter.bytesPerSecond ?? 0;
  assert.ok(afterDrop < 850_000, `${afterDrop}`);
  meter.add(transfer(4_000_000, 21_000, 22_000));
  assert.ok((meter.bytesPerSecond ?? 0) < 1_200_000);
});

test("a moving average starts at its first value", () => {
  const e = new Ewma(3);
  e.add(1, 10);
  assert.ok(Math.abs(e.value - 10) < 1e-9);
});
