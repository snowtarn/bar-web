import assert from "node:assert/strict";
import { test } from "node:test";
import { previewEntries, previewName } from "./game-previews.mjs";

const SHEET = 22_369_776; // 4096 texels a side
const file = (name, size = SHEET) => ({ name, md5: "0eed08", size });

test("a unit's large texture has a preview, beside its file in the content store", () => {
  const entries = previewEntries([file("unittextures/Arm_color.dds")]);
  assert.deepEqual(entries.get(previewName("UnitTextures/arm_color.dds")), {
    path: "preview/512/pool/0e/ed08.gz",
    stamp: "0eed08",
  });
});

test("small textures, normal maps, atlases and other files have none", () => {
  const without = [
    file("unittextures/chicken_color.dds", 1_398_256),
    file("unittextures/arm_normal.dds"),
    file("unittextures/decals/atlas.dds"),
    file("unittextures/arm_color.tga"),
    file("objects3d/armcom.s3o"),
  ];
  assert.equal(previewEntries(without).size, 0);
});
