import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { EXCLUDED, fetchPlan, isFetched, kindOf } from "./prefetch.mjs";

// The file names of BAR test-32128's package index (names only; no sizes or hashes).
const FIXTURE = new URL(
  "../../../tests/fixtures/package-index/bar-test-32128-names.txt.gz",
  import.meta.url,
);
const realNames = () => gunzipSync(readFileSync(FIXTURE)).toString("utf8").trim().split("\n");
const asFiles = (names) => names.map((name, i) => ({ name, md5: String(i), size: 1 }));
const names = (files) => files.map((f) => f.name);
const extensionOf = (name) => /\.[^./]*$/.exec(name.toLowerCase())?.[0] ?? "";

test("a file's kind is its type, whatever its folder", () => {
  assert.equal(kindOf("units/armcom.lua"), "data");
  assert.equal(kindOf("objects3d/Units/ARMCOM.S3O"), "model");
  assert.equal(kindOf("anywhere/else/armcom.s3o"), "model");
  assert.equal(kindOf("unittextures/arm_color.dds"), "texture");
  assert.equal(kindOf("sounds/weapons/laser.wav"), "sound");
  assert.equal(kindOf("music/peace/track.ogg"), "sound");
  assert.equal(kindOf("fonts/fallbacks/SourceHanSans.ttc"), "font collection");
  assert.equal(kindOf("LICENSE"), "data");
});

test("textures, sounds, video and font collections are not fetched; everything else is", () => {
  for (const ext of Object.values(EXCLUDED).flat()) assert.equal(isFetched(`a/b${ext}`), false);
  for (const name of ["modinfo.lua", "scripts/units/armcom.cob", "fonts/a.ttf", "gamedata/a.json"])
    assert.equal(isFetched(name), true);
});

test("models go to the background, the other fetched files come ahead", () => {
  const plan = fetchPlan(asFiles(["modinfo.lua", "objects3d/a.s3o", "a.png", "b.ogg"]));
  assert.deepEqual(names(plan.ahead), ["modinfo.lua"]);
  assert.deepEqual(names(plan.background), ["objects3d/a.s3o"]);
});

test("each part of the plan comes small first", () => {
  const files = [
    { name: "big.lua", md5: "1", size: 300 },
    { name: "small.lua", md5: "2", size: 10 },
  ];
  assert.deepEqual(names(fetchPlan(files).ahead), ["small.lua", "big.lua"]);
});

test("on a real package index the plan holds no excluded type and has the game's scripts", () => {
  const plan = fetchPlan(asFiles(realNames()));
  const planned = [...plan.ahead, ...plan.background].map((f) => f.name);
  const excluded = new Set(Object.values(EXCLUDED).flat());
  assert.deepEqual(
    planned.filter((name) => excluded.has(extensionOf(name))),
    [],
  );
  assert.ok(names(plan.ahead).includes("modinfo.lua"));
  assert.ok(names(plan.ahead).includes("gamedata/unitdefs.lua"));
  assert.ok(
    plan.background.every(
      (f) => f.name.toLowerCase().endsWith(".s3o") || kindOf(f.name) === "model",
    ),
  );
});

test("on a real package index the plan names 7,282 of its 19,030 files", () => {
  const all = realNames();
  const plan = fetchPlan(asFiles(all));
  assert.deepEqual(
    { all: all.length, ahead: plan.ahead.length, background: plan.background.length },
    { all: 19030, ahead: 5241, background: 2041 },
  );
});
