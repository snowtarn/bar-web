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
