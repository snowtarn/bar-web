import assert from "node:assert/strict";
import { test } from "node:test";
import type { MapInfoRecord } from "../reader/records.ts";
import { planeColour, planeShare, surroundings } from "./map-surroundings.ts";

const TEAL: [number, number, number] = [0, 0.15, 0.15];
const ENGINE_DEFAULT: [number, number, number] = [0, 0.4, 0];

function map(over: Partial<MapInfoRecord>): MapInfoRecord {
  return {
    hasWater: false,
    voidWater: false,
    minHeight: 0,
    maxHeight: 500,
    waterSurfaceColour: [0.75, 0.8, 0.85],
    waterPlaneColour: ENGINE_DEFAULT,
    name: "test",
    fileName: "maps/test.smf",
    ...over,
  };
}

test("the engine's default plane colour means the map sets none", () => {
  assert.equal(planeColour(ENGINE_DEFAULT), null);
  assert.equal(planeColour([0, Math.fround(0.4), 0]), null);
  assert.deepEqual(planeColour(TEAL), TEAL);
});

test("a water map with a plane colour has the endless ocean", () => {
  const s = surroundings(map({ hasWater: true, waterPlaneColour: TEAL }));
  assert.equal(s.endlessOcean, true);
  assert.equal(s.extension, true);
  assert.deepEqual(s.plane, TEAL);
});

test("a water map without a plane colour has its water on the map only", () => {
  const s = surroundings(map({ hasWater: true }));
  assert.equal(s.endlessOcean, false);
  assert.equal(s.plane, null);
});

test("a dry map with a plane colour has the colour in its sky, no ocean", () => {
  const s = surroundings(map({ waterPlaneColour: TEAL }));
  assert.equal(s.endlessOcean, false);
  assert.deepEqual(s.plane, TEAL);
});

test("a void-water map has neither the extension nor the ocean", () => {
  const s = surroundings(map({ voidWater: true, waterPlaneColour: TEAL }));
  assert.equal(s.extension, false);
  assert.equal(s.endlessOcean, false);
  assert.equal(s.voidWater, true);
});

test("the sky is the plane colour looking down, none towards the horizon", () => {
  assert.equal(planeShare(-0.9), 1);
  assert.equal(planeShare(-0.5), 1);
  assert.equal(planeShare(-0.2), 0);
  assert.equal(planeShare(0.3), 0);
  assert.ok(planeShare(-0.35) > 0 && planeShare(-0.35) < 1);
});
