import assert from "node:assert/strict";
import { test } from "node:test";
import { featureSurface, Surface } from "./feature-surface.ts";

test("trees, rocks and props get BAR's fixed feature surface", () => {
  for (const name of [
    "treetype3",
    "euro_birch_tree_01_1",
    "cycas2",
    "rock1",
    "ad0_aleppo2_dense_dead_l",
  ])
    assert.equal(featureSurface(name), Surface.matte, name);
});

test("wrecks and BAR's PBR features read their second texture", () => {
  for (const name of ["armstump_dead", "corak_heap", "raptor_egg_s", "pilha_crystal1"])
    assert.equal(featureSurface(name), Surface.textured, name);
});
