import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { finerModels, withFinerModels } from "./finer-models.mjs";

const CONTENT = { base: "http://x/content", fallbacks: [] };
const LIST = {
  models: { "objects3d/units/tank.s3o": { textures: ["t_color.dds", "t_other.dds"], levels: [] } },
  files: [
    { path: "levels/tank.0.level", url: "sha256/aa.gz", bytes: 10, group: "models" },
    { path: "unittextures/t_color.dds", url: "sha256/bb.gz", bytes: 1e6, group: "models" },
  ],
};
const FILES = {
  "http://x/content/model-sets/ultra.json": JSON.stringify(LIST),
  "http://x/content/sha256/aa.gz": gzipSync("level"),
  "http://x/content/sha256/bb.gz": gzipSync("colour"),
  "http://x/content/preview/512/sha256/bb.gz": gzipSync("small colour"),
};

function setUp(files = FILES) {
  const run = { asked: [], levels: null };
  const fetchFn = async (url) => {
    run.asked.push(`${url}`);
    return new Response(files[url] ?? null, { status: files[url] ? 200 : 404 });
  };
  const viewer = {
    enableLevels: (levels) => {
      run.levels = levels;
    },
  };
  return { ...run, run, viewer, finer: finerModels(CONTENT, fetchFn) };
}

const text = (bytes) => bytes && new TextDecoder().decode(bytes);

test("nothing is asked for until the quality is ultra, and the list then once", async () => {
  const { run, viewer, finer } = setUp();
  await finer.qualityIs("high", viewer);
  assert.equal(await finer.read("unittextures/t_color.dds"), null);
  assert.deepEqual(run.asked, []);
  await finer.qualityIs("ultra", viewer);
  await finer.qualityIs("ultra", viewer);
  assert.deepEqual(run.asked, ["http://x/content/model-sets/ultra.json"]);
});

test("the viewer reads levels from the store", async () => {
  const { run, viewer, finer } = setUp();
  await finer.qualityIs("ultra", viewer);
  assert.deepEqual(run.levels.index.models, LIST.models);
  assert.equal(text(await run.levels.fetch({ file: "tank.0.level" })), "level");
});

test("without a published list the game's own models stay", async () => {
  const { run, viewer, finer } = setUp({});
  await finer.qualityIs("ultra", viewer);
  assert.equal(run.levels, null);
});

test("their textures and previews come first, every other file is the game's", async () => {
  const { viewer, finer } = setUp();
  await finer.qualityIs("ultra", viewer);
  const game = { fetch: async (path) => `game's ${path}`, parseModel: 1 };
  const assets = withFinerModels(game, finer);
  assert.equal(text(await assets.fetch("unittextures/T_color.dds")), "colour");
  assert.equal(text(await assets.preview("unittextures/T_color.dds")), "small colour");
  assert.equal(await assets.fetch("objects3d/a.s3o"), "game's objects3d/a.s3o");
  assert.equal(await assets.preview("unittextures/a.dds"), null);
  assert.equal(assets.parseModel, 1);
});
