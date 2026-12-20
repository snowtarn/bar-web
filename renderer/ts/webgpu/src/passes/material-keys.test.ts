import assert from "node:assert/strict";
import { test } from "node:test";
import { Surface } from "../../../scene/dist/index.js";
import { materialsNaming } from "./material-keys.ts";

const material = (...textures: (string | null)[]) => ({ textures, surface: Surface.textured });

test("a texture is bound anew in every material that samples it, and only there", () => {
  const materials = [
    material("arm", "arm2", null),
    material("cor", "cor2", null),
    material(null, "arm"),
  ];
  assert.deepEqual(materialsNaming(materials, "arm"), [0, 2]);
  assert.deepEqual(materialsNaming(materials, "cor2"), [1]);
  assert.deepEqual(materialsNaming(materials, "wreck"), []);
});
