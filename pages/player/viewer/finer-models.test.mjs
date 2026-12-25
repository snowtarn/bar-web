import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { finerModels, withFinerModels } from "./finer-models.mjs";

const BASE = "http://x/finer-models/";
const LIST = {
  models: { "objects3d/units/tank.s3o": { textures: ["t_color.dds", "t_other.dds"], levels: [] } },
  files: [
    { path: "levels/tank.0.level", url: "sha256/aa.gz", bytes: 10, group: "models" },
    { path: "unittextures/t_color.dds.1024", url: "sha256/cc.gz", bytes: 5e5, group: "models" },
    { path: "unittextures/t_color.dds", url: "sha256/bb.gz", bytes: 1e6, group: "models" },
  ],
};
const FILES = {
  "http://x/finer-models/model-sets/ultra.json": JSON.stringify(LIST),
  "http://x/finer-models/sha256/aa.gz": gzipSync("level"),
  "http://x/finer-models/sha256/bb.gz": gzipSync("colour"),
  "http://x/finer-models/sha256/cc.gz": gzipSync("half the colour"),
  "http://x/finer-models/preview/512/sha256/bb.gz": gzipSync("small colour"),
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
  return { ...run, run, viewer, finer: finerModels(fetchFn, BASE) };
}

const text = (bytes) => bytes && new TextDecoder().decode(bytes);

test("nothing is asked for until the quality is ultra, and the list then once", async () => {
  const { run, viewer, finer } = setUp();
  await finer.qualityIs("high", viewer);
  assert.equal(await finer.read("unittextures/t_color.dds"), null);
  assert.deepEqual(run.asked, []);
  await finer.qualityIs("ultra", viewer);
  await finer.qualityIs("ultra", viewer);
  assert.deepEqual(run.asked, ["http://x/finer-models/model-sets/ultra.json"]);
});

test("the viewer reads levels from the store", async () => {
  const { run, viewer, finer } = setUp();
  await finer.qualityIs("ultra", viewer);
  assert.deepEqual(run.levels.index.models, LIST.models);
  assert.equal(text(await run.levels.fetch({ file: "tank.0.level" })), "level");
});

async function levelsWhen(answer) {
  let levels = null;
  const finer = finerModels(answer, BASE);
  await finer.qualityIs("ultra", { enableLevels: (given) => (levels = given) });
  return levels;
}

test("a site without a set draws the game's own models, quietly", async () => {
  const html = { headers: { "content-type": "text/html" } };
  assert.equal(await levelsWhen(async () => new Response(null, { status: 404 })), null);
  assert.equal(await levelsWhen(async () => new Response("<p>Log in", html)), null);
  assert.equal(await levelsWhen(async () => new Response("<p>Log in")), null);
});

// How often the list is asked for, and whether it came, when `first` is the first answer.
async function listAfter(first) {
  const run = { asked: 0, levels: false };
  const answer = async () => (run.asked++ === 0 ? first() : Response.json(LIST));
  const finer = finerModels(answer, BASE);
  await finer.qualityIs("ultra", { enableLevels: () => (run.levels = true) });
  await finer.retryLost();
  await finer.retryLost();
  return run;
}

test("a list that could not be read is asked for again until it is here", async () => {
  const noConnection = () => Promise.reject(new TypeError("Failed to fetch"));
  const serverError = () => new Response(null, { status: 503 });
  assert.deepEqual(await listAfter(noConnection), { asked: 2, levels: true });
  assert.deepEqual(await listAfter(serverError), { asked: 2, levels: true });
});

test("a list that is missing is not asked for again", async () => {
  const missing = () => new Response(null, { status: 404 });
  assert.deepEqual(await listAfter(missing), { asked: 1, levels: false });
});

test("a set that is switched off is an empty list", async () => {
  assert.equal(await levelsWhen(async () => Response.json({})), null);
});

test("their textures and previews come first, every other file is the game's", async () => {
  const { viewer, finer } = setUp();
  await finer.qualityIs("ultra", viewer);
  const game = { fetch: async (path) => `game's ${path}`, parseModel: 1 };
  const assets = withFinerModels(game, finer);
  assert.equal(text(await assets.fetch("unittextures/T_color.dds")), "colour");
  assert.equal(text(await assets.preview("unittextures/T_color.dds")), "small colour");
  assert.equal(text(await assets.half("unittextures/T_color.dds")), "half the colour");
  assert.equal(await assets.half("unittextures/a.dds"), null);
  assert.equal(await assets.fetch("objects3d/a.s3o"), "game's objects3d/a.s3o");
  assert.equal(await assets.preview("unittextures/a.dds"), null);
  assert.equal(assets.parseModel, 1);
});
