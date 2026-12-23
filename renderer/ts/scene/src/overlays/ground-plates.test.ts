import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { INSTANCE_FLOATS } from "../units/unit-batches.ts";
import { GroundPlates, PLATE_FLOATS, plateRects } from "./ground-plates.ts";

const ATLAS_TABLE = `local atlas = {
  atlasimage = "unittextures/decals/unitaoplates_atlas.dds",
  width = 2048,
  ["unittextures/decals/armFus_aoplane.dds"] = {0.25,0.3125,0.625,0.6875,128,128},
}`;

const def = (name: string) => ({ name }) as UnitDefInfo;
const FUSION = 0;
const TANK = 1;

// One model instance of definition `key` at (10, 20, 30), turned by `yaw`.
function instance(key: number, yaw = 0, fade = 1) {
  const models = new Float32Array(INSTANCE_FLOATS);
  models.set([10, 20, 30, 0, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), fade]);
  return { models, ranges: new Uint32Array([key, 0, 1]), rangeCount: 1 };
}

function plates(name = "armfus"): GroundPlates {
  const p = new GroundPlates();
  p.setDefs([def(name), def("armstump")]);
  p.setPlates({ armfus: ["armfus", 128, 96] }, plateRects(ATLAS_TABLE));
  return p;
}

function plateUnder(...args: Parameters<typeof instance>): number[] {
  const p = plates();
  p.write(instance(...args));
  return [...p.data.subarray(0, p.count * PLATE_FLOATS)].map((v) => Math.round(v * 1e4) / 1e4);
}

test("a building has its plate where it stands, with its size and its part of the atlas", () => {
  assert.deepEqual(plateUnder(FUSION), [10, 20, 30, 1, 1, 0, 64, 48, 0.25, 0.3125, 0.625, 0.6875]);
});

test("a plate turns with its building and fades with its model", () => {
  const [, , , alpha, x, z] = plateUnder(FUSION, Math.PI / 2, 0.5);
  assert.deepEqual([alpha, x, z], [0.5, 0, -1]);
});

test("a unit without a plate has none, and nothing has one before the atlas is in", () => {
  assert.deepEqual(plateUnder(TANK), []);
  const early = new GroundPlates();
  early.setDefs([def("armfus")]);
  early.write(instance(FUSION));
  assert.equal(early.count, 0);
});

test("the wrecks' atlas is read too: its names have sizes and other endings", () => {
  const table =
    '["unittextures/decals_features/armX_dead_6_4.5_aoplane.tga"] = {0,0.5,0.5,1,64,64},';
  assert.deepEqual([...plateRects(table).keys()], ["armx_dead_6_4.5"]);
});

test("a scavengers' building has the plate of the players'", () => {
  const p = plates("armfus_scav");
  p.write(instance(FUSION));
  assert.equal(p.count, 1);
});
