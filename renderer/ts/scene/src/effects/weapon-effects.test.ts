import assert from "node:assert/strict";
import { test } from "node:test";
import { type WeaponTable, weaponEffect } from "./weapon-effects.ts";

const TABLE: WeaponTable = {
  armjeth_missile: ["missiletrailaa", 1],
  armcomlvl3_launcher: ["missiletrailmedium-starburst", 1],
  armsub_torpedo: ["torpedotrail-small", 0],
};

test("a weapon's effect and smoke are found by its name", () => {
  assert.deepEqual(weaponEffect(TABLE, "armjeth_missile"), { tag: "missiletrailaa", smokes: true });
  assert.equal(weaponEffect(TABLE, "constructor"), undefined);
});

test("a scavenger's missile burns purple, its torpedo is as the original's", () => {
  assert.equal(weaponEffect(TABLE, "armjeth_scav_missile")?.tag, "missiletrailaa-purple");
  assert.equal(weaponEffect(TABLE, "armsub_scav_torpedo")?.tag, "torpedotrail-small");
});

test("a decoy commander has its commander's weapons", () => {
  assert.equal(weaponEffect(TABLE, "armdecomlvl3_launcher")?.tag, "missiletrailmedium-starburst");
});
