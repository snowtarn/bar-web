import assert from "node:assert/strict";
import { test } from "node:test";
import { engineSources } from "./range-sources.mjs";

const units = new Map([
  [4, { id: 4, radar: 1200, weapons: [{ range: 300, type: "Cannon", ground: true }] }],
]);

test("until the engine has answered there are no ranges and no sensors", () => {
  const sources = engineSources({ units: new Promise(() => {}) });
  assert.equal(sources.ranges().size, 0);
  assert.equal(sources.sensorsOf(4), null);
});

test("once it has, the ranges and the sensors are the definitions'", async () => {
  const sources = engineSources({ units: Promise.resolve(units) });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(sources.ranges().get(4), { ground: 300, water: 0, air: 0, nuke: 0 });
  assert.equal(sources.sensorsOf(4).radar, 1200);
  assert.equal(sources.sensorsOf(5), null);
});

test("a guess stands in until the engine has answered, and when it fails to", async () => {
  const guess = {
    ranges: () => new Map([[4, { ground: 250 }]]),
    sensorsOf: () => ({ radar: 1000 }),
  };
  const failed = Promise.reject(new Error("no data"));
  const waiting = engineSources({ units: failed }, guess);
  await failed.catch(() => {});
  assert.equal(waiting.ranges().get(4).ground, 250);
  assert.equal(waiting.sensorsOf(4).radar, 1000);

  const answered = engineSources({ units: Promise.resolve(units) }, guess);
  await Promise.resolve();
  assert.equal(answered.ranges().get(4).ground, 300);
  assert.equal(answered.sensorsOf(5), null);
});
