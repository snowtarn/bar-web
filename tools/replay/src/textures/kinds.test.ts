import assert from "node:assert/strict";
import { test } from "node:test";
import { kindOf } from "./kinds.ts";

const NAMES = {
  mapFile: "maps/Isidis_Crack.smf",
  splatDistrTex: "maps/isidis_crack_splat_distribution.tga",
  splatDetailNormalTex: ["maps/ground22.tga", "maps/sand.png", "", ""],
  blendNormalsTex: "maps/isidis_crack_normals.dds",
  specularTex: "maps/isidis_crack_speculartex.dds",
};

test("each file of a recording's list has its kind, or none", () => {
  const kinds = [
    "unittextures/arm_color.dds",
    "unittextures/fernsa.tga",
    "maps/isidis_crack.smt",
    "maps/isidis_crack.smf",
    "maps/isidis_crack_splat_distribution.tga",
    "maps/sand.png",
    "maps/isidis_crack_normals.dds",
    "maps/isidis_crack_speculartex.dds",
    "maps/ground22.bmp",
    "unitpics/armck.dds",
    "icons/kbot.png",
    "objects3d/armpw.s3o",
    "luaui/images/decals_gl4/decalsgl4_atlas_diffuse.dds",
    "luaui/images/decals_gl4/decalsgl4_atlas_normal.dds",
    "luaui/images/decals_gl4/decalsgl4_atlas_diffuse.lua",
  ].map((p) => kindOf(p, NAMES));
  assert.deepEqual(kinds, [
    "unit",
    "unit",
    "tiles",
    "minimap",
    "splat-distribution",
    "splat-normals",
    "blend-normals",
    "specular",
    null,
    null,
    null,
    null,
    "decal",
    "decal",
    null,
  ]);
});
