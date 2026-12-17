import assert from "node:assert/strict";
import { test } from "node:test";
import type { TextureData } from "../terrain/texture-data.ts";
import { LoadBudget } from "../viewer/load-budget.ts";
import {
  type ModelAssets,
  ModelLoader,
  type ModelSink,
  modelPaths,
  normalTextureNames,
  type ParsedModel,
  texturePaths,
} from "./model-loader.ts";

const TEXTURE: TextureData = { format: "rgba8unorm", levels: [] };

// A triangle; the file's bytes are the texture names, separated by a comma.
function parse(bytes: Uint8Array): ParsedModel {
  const [tex1 = "", tex2 = ""] = new TextDecoder().decode(bytes).split(",");
  return {
    pieces: [{ parent: -1, offset: [0, 0, 0], firstVertex: 0, vertexCount: 3 }],
    vertices: new Float32Array(24),
    indices: Uint32Array.of(0, 1, 2),
    textures: [tex1, tex2],
  };
}

// Files by path (any case, as in the engine's file system); every fetch is
// logged; at most one is in flight at a time.
function fakeAssets(files: Record<string, string>) {
  const fetched: string[] = [];
  let inFlight = 0;
  const assets: ModelAssets = {
    async fetch(path) {
      assert.equal(inFlight++, 0, "two requests at once");
      fetched.push(path);
      await Promise.resolve();
      inFlight--;
      const text = files[path.toLowerCase()];
      return text === undefined ? null : new TextEncoder().encode(text);
    },
    parseModel: parse,
    async parseTexture(bytes) {
      if (new TextDecoder().decode(bytes) === "bad") throw new Error("unreadable");
      return TEXTURE;
    },
  };
  return { assets, fetched };
}

function fakeSink() {
  const textures = new Set<string>();
  const models = new Map<number, (string | null)[]>();
  const materials: (string | null)[][] = [];
  const sink: ModelSink = {
    hasTexture: (key) => textures.has(key),
    addTexture: (key) => void textures.add(key),
    material: (a, b, normals) => materials.push(normals ? [a, b, normals] : [a, b]) - 1,
    setModel: (def, _mesh, material) => void models.set(def, materials[material] ?? [null, null]),
  };
  return { sink, textures, models };
}

function load(files: Record<string, string>, wanted: [number, string][]) {
  const { assets, fetched } = fakeAssets(files);
  const { sink, textures, models } = fakeSink();
  const loaded: number[] = [];
  const loader = new ModelLoader(assets, sink, (def) => loaded.push(def));
  for (const [def, name] of wanted) loader.want(def, name);
  return { loader, fetched, textures, models, loaded };
}

const ARM = {
  "objects3d/units/armpw.s3o": "Arm_color.dds,arm_other.dds",
  "objects3d/units/armck.s3o": "arm_color.dds,arm_other.dds",
  "unittextures/arm_color.dds": "",
  "unittextures/arm_other.dds": "",
};

test("models are looked for under objects3d/ first, then as named", () => {
  assert.deepEqual(modelPaths("units/armpw.s3o"), ["objects3d/units/armpw.s3o", "units/armpw.s3o"]);
  assert.deepEqual(modelPaths("Objects3D/x.s3o"), ["Objects3D/x.s3o"]);
  assert.deepEqual(texturePaths("arm.dds"), ["unittextures/arm.dds", "arm.dds"]);
});

test("loads a model and its two textures, one request at a time", async () => {
  const run = load(ARM, [[5, "units/armpw.s3o"]]);
  await run.loader.settled();
  assert.deepEqual(run.fetched, [
    "objects3d/units/armpw.s3o",
    "unittextures/Arm_color.dds",
    "unittextures/arm_other.dds",
  ]);
  assert.deepEqual(run.models.get(5), ["arm_color.dds", "arm_other.dds"]);
  assert.deepEqual(run.loaded, [5]);
});

test("a texture shared by name (in any case) is loaded once", async () => {
  const run = load(ARM, [
    [5, "units/armpw.s3o"],
    [6, "units/armck.s3o"],
  ]);
  await run.loader.settled();
  assert.equal(run.fetched.filter((p) => p.endsWith(".dds")).length, 2);
  assert.equal(run.loader.stats.textures, 2);
});

test("a definition is loaded once however often it is wanted", async () => {
  const run = load(ARM, [
    [5, "units/armpw.s3o"],
    [5, "units/armpw.s3o"],
  ]);
  await run.loader.settled();
  assert.equal(run.loader.stats.wanted, 1);
});

test("a model that is not found fails with its reason, the others still load", async () => {
  const run = load(ARM, [
    [7, "units/missing.s3o"],
    [5, "units/armpw.s3o"],
  ]);
  await run.loader.settled();
  assert.deepEqual(run.loader.stats.failed, [
    { def: 7, file: "units/missing.s3o", reason: "Error: not found" },
  ]);
  assert.deepEqual(run.loaded, [5]);
});

test("a texture that cannot be read leaves the stand-in, and is not asked for again", async () => {
  const files = { ...ARM, "unittextures/arm_color.dds": "bad" };
  const run = load(files, [
    [5, "units/armpw.s3o"],
    [6, "units/armck.s3o"],
  ]);
  await run.loader.settled();
  assert.deepEqual(run.models.get(5), [null, "arm_other.dds"]);
  assert.equal(run.loader.stats.textureFailures.length, 1);
  assert.equal(run.fetched.filter((p) => p.toLowerCase().includes("arm_color")).length, 1);
});

test("a model without texture names gets the stand-ins", async () => {
  const run = load({ "objects3d/plain.s3o": "," }, [[3, "plain.s3o"]]);
  await run.loader.settled();
  assert.deepEqual(run.models.get(3), [null, null]);
});

test("the statistics count files, bytes and time", async () => {
  const run = load(ARM, [[5, "units/armpw.s3o"]]);
  await run.loader.settled();
  const { files, bytes, models, firstWantedAt, lastLoadedAt, busyMs, fetchMs } = run.loader.stats;
  assert.deepEqual([files, bytes, models], [3, "Arm_color.dds,arm_other.dds".length, 1]);
  assert.ok(busyMs >= fetchMs);
  assert.ok(firstWantedAt !== null && lastLoadedAt !== null && lastLoadedAt >= firstWantedAt);
  assert.equal(run.loader.idle, true);
});

test("a normal map is looked for next to the colour texture, by BAR's names", () => {
  assert.deepEqual(normalTextureNames("Arm_color.dds"), ["Arm_normal.dds", "Arm_color_normal.dds"]);
  assert.deepEqual(normalTextureNames("crab_tex.tga"), ["crab_tex_normal.dds"]);
  assert.deepEqual(normalTextureNames(""), []);
});

test("with normals on, a model's material has its normal map; none is not a failure", async () => {
  const files = {
    ...ARM,
    "unittextures/arm_normal.dds": "",
    "objects3d/crab.s3o": "crab.dds,crab_other.dds",
    "unittextures/crab.dds": "",
    "unittextures/crab_other.dds": "",
  };
  const { assets } = fakeAssets(files);
  const { sink, models } = fakeSink();
  const loader = new ModelLoader(assets, sink, () => {});
  loader.normals = true;
  loader.want(5, "units/armpw.s3o");
  loader.want(6, "crab.s3o");
  await loader.settled();
  assert.deepEqual(models.get(5), ["arm_color.dds", "arm_other.dds", "arm_normal.dds"]);
  assert.deepEqual(models.get(6), ["crab.dds", "crab_other.dds"]);
  assert.equal(loader.stats.textureFailures.length, 0);
});

test("with a budget the loader takes files only as frames pay for them", async () => {
  const { assets, fetched } = fakeAssets(ARM);
  const budget = new LoadBudget(10); // bytes a frame: each file here is 10 to 30 bytes
  const loader = new ModelLoader(assets, fakeSink().sink, () => {}, budget);
  loader.want(5, "units/armpw.s3o");
  const idle = () => new Promise((resolve) => setImmediate(resolve));
  await idle();
  const first = fetched.length;
  assert.ok(first >= 1 && first < 3, `${first} files before any frame`);
  for (let i = 0; i < 20 && !loader.idle; i++) {
    budget.frame();
    await idle();
  }
  assert.equal(loader.idle, true);
  assert.equal(fetched.length, 3);
});
