import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXED_SETUP } from "../skirmish/setup.mjs";
import { firstModels, firstOpened } from "./first-models.mjs";

const SETUP = { ...FIXED_SETUP, faction: "Cortex", ais: [{ ai: "SimpleAI", faction: "Armada" }] };

test("the commanders come first, the player's before the others, then their textures' previews", () => {
  assert.deepEqual(firstModels(SETUP).slice(0, 6), [
    "objects3d/units/corcom.s3o",
    "objects3d/units/armcom.s3o",
    "preview/unittextures/cor_color.dds",
    "preview/unittextures/cor_other.dds",
    "preview/unittextures/arm_color.dds",
    "preview/unittextures/arm_other.dds",
  ]);
});

test("of the other models only those that the player's commander builds", () => {
  const built = firstModels(SETUP).slice(6);
  assert.ok(built.includes("objects3d/units/cormex.s3o"));
  assert.ok(built.every((name) => name.startsWith("objects3d/units/cor")));
});

test("the engine opens each side's first unit scripts, the player's before the others", () => {
  const scripts = firstOpened(SETUP).filter((name) => name.endsWith(".cob"));
  assert.equal(scripts[0], "scripts/units/corcom.cob");
  assert.ok(scripts.includes("scripts/units/cormex.cob"));
  assert.ok(scripts.includes("scripts/units/armcom.cob"));
});

test("a replay's sides are not known: nothing of theirs comes first", () => {
  assert.deepEqual(firstModels({ game: "BAR", map: {} }), []);
});
