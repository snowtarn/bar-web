import assert from "node:assert/strict";
import { test } from "node:test";
import { SNOW_FLOATS, Snow, snowsOn } from "./snow.ts";

const sunkAt = (time: number) => {
  const snow = new Snow("Glacier Pass 1.2");
  snow.build(time);
  return snow.data[1] as number;
};

test("it snows on the maps whose names say so", () => {
  assert.deepEqual(["Avalanche 3.4", "Ice Scream v2.5.2"].map(snowsOn), [true, true]);
  assert.deepEqual(["Supreme Isthmus v2.1", "Sacrifice_v1"].map(snowsOn), [false, false]);
});

test("no layer on a map without snow, or before a frame is read", () => {
  const dry = new Snow("Supreme Isthmus v2.1");
  dry.build(100);
  assert.equal(dry.count, 0);
  const snow = new Snow("Avalanche 3.4");
  snow.build(-Infinity);
  assert.equal(snow.count, 0);
});

test("the flakes sink with the simulation's time and stay within their cube", () => {
  assert.equal(sunkAt(0), 0);
  assert.equal(sunkAt(30), 75);
  assert.ok(sunkAt(108_000) < 5500);
});

test("the low preset has fewer layers", () => {
  const snow = new Snow("Avalanche 3.4");
  snow.build(10);
  const all = snow.count;
  snow.full = false;
  snow.build(10);
  assert.ok(snow.count > 0 && snow.count < all);
  assert.equal(snow.data.length, all * SNOW_FLOATS);
});
