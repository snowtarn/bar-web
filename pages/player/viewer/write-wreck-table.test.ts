import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { WreckPlate } from "../../../renderer/ts/scene/dist/index.js";
import {
  blobAt,
  featurePicture,
  featurePictures,
  fitted,
  SAMPLES,
  tableModule,
  wreckPicture,
} from "./write-wreck-table.ts";

test("a picture's name gives its wreck and its sizes", () => {
  const { name, x, z } = wreckPicture("armCom_dead_6_4.5") ?? {};
  assert.deepEqual([name, x, z], ["armcom_dead", 96, 72]);
  assert.equal(wreckPicture("cor3X3A_4_4")?.name, "cor3x3a");
  assert.equal(wreckPicture("rocks30_def_01"), null);
});

test("a feature file's line gives its model, picture, sizes and opacity", () => {
  assert.deepEqual(
    featurePicture("rocks30/rocks30_snow_02.s3o\trocks30_def_02_aoplane.tga\t5\t6\t0.9"),
    { name: "rocks30_snow_02", image: "rocks30_def_02", x: 80, z: 96, alpha: 0.9 },
  );
});

test("a feature file that looks for a map's textures lists the models that need them", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "features-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "rocks.lua");
  writeFileSync(
    file,
    `local biome = VFS.FileExists("unittextures/rock_map.dds") and "map" or "def"
return { rock = { object = "rock_" .. biome .. ".s3o", customparams = {
  decalinfo_texfile = "rock_aoplane.tga", decalinfo_sizex = "5", decalinfo_sizez = "5" } } }`,
  );
  assert.deepEqual(
    featurePictures(file).map((picture) => picture.name),
    ["rock_map"],
  );
});

// The darkness of `plate` as a picture of a square 100 elmos wide.
function pictureOf(plate: WreckPlate) {
  const at = (i: number) => ((i + 0.5) / SAMPLES - 0.5) * 100;
  const values = Float32Array.from({ length: SAMPLES * SAMPLES }, (_, i) =>
    blobAt(plate, at(i % SAMPLES), at(Math.floor(i / SAMPLES))),
  );
  return { values, x: 100, z: 100 };
}

test("a picture of a blob is fitted with that blob", () => {
  const plate = [20, 10, 15, 0.5, 3, -6] as const;
  fitted(pictureOf(plate)).forEach((value, i) => {
    assert.ok(Math.abs(value - (plate[i] as number)) < 0.2, `${value} for ${plate[i]}`);
  });
});

test("the module names the commit and has one line a model", () => {
  const text = tableModule([["armcom_dead", [12.6, 19, 26.2, 0.587, 0.4, -5.7]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}armcom_dead: \[13, 19, 26, 0.59, 0, -6\],$/m);
});
