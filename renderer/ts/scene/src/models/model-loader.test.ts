import assert from "node:assert/strict";
import { test } from "node:test";
import type { TextureData } from "../terrain/texture-data.ts";
import { LoadBudget } from "../viewer/load-budget.ts";
import {
  type LoaderLimits,
  type ModelAssets,
  ModelLoader,
  type ModelSink,
  modelPaths,
  normalTextureNames,
  type ParsedModel,
  texturePaths,
} from "./model-loader.ts";

// A texture's bytes become its format, so that a test can tell which file a texture came from.
const textureOf = (bytes: Uint8Array) =>
  ({ format: new TextDecoder().decode(bytes), levels: [] }) as unknown as TextureData;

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

const bytesOf = (files: Record<string, string>, path: string) => {
  const text = files[path.toLowerCase()];
  return text === undefined ? null : new TextEncoder().encode(text);
};

// Files (and previews) by path, in any case as in the engine's file system; every fetch is
// logged (a preview as "preview:<path>", a middle step as "half:<path>"); at most `atOnce` are in flight at a time.
function fakeAssets(
  files: Record<string, string>,
  previews: Record<string, string> = {},
  atOnce = 1,
  halves: Record<string, string> = {},
) {
  const fetched: string[] = [];
  const state = { inFlight: 0, most: 0 };
  const served = async (log: string, bytes: Uint8Array | null) => {
    state.most = Math.max(state.most, ++state.inFlight);
    assert.ok(state.inFlight <= atOnce, `more than ${atOnce} requests at once`);
    fetched.push(log);
    await new Promise((resolve) => setImmediate(resolve));
    state.inFlight--;
    return bytes;
  };
  const assets: ModelAssets = {
    fetch: (path) => served(path, bytesOf(files, path)),
    preview: async (path) => {
      const bytes = bytesOf(previews, path);
      return bytes && served(`preview:${path}`, bytes);
    },
    half: async (path) => {
      const bytes = bytesOf(halves, path);
      return bytes && served(`half:${path}`, bytes);
    },
    parseModel: parse,
    async parseTexture(bytes) {
      if (new TextDecoder().decode(bytes) === "bad") throw new Error("unreadable");
      return textureOf(bytes);
    },
  };
  return { assets, fetched, state };
}

// The sink's textures by key (their file's text), each model's material (texture keys), and
// what it was told in order.
function fakeSink() {
  const textures = new Map<string, string>();
  const models = new Map<number, (string | null)[]>();
  const materials: (string | null)[][] = [];
  const events: string[] = [];
  const sink: ModelSink = {
    setTexture: (key, texture) => {
      textures.set(key, texture.format);
      events.push(`texture ${key}=${texture.format}`);
    },
    material: (a, b, normals) => materials.push(normals ? [a, b, normals] : [a, b]) - 1,
    setModel: (def, _mesh, material) => {
      models.set(def, materials[material] ?? [null, null]);
      events.push(`model ${def}`);
    },
  };
  return { sink, textures, models, events };
}

function load(
  files: Record<string, string>,
  wanted: [number, string][],
  {
    previews = {},
    halves = {},
    concurrency = 1,
  }: {
    previews?: Record<string, string>;
    halves?: Record<string, string>;
    concurrency?: number;
  } = {},
) {
  const { assets, fetched, state } = fakeAssets(files, previews, concurrency, halves);
  const { sink, textures, models, events } = fakeSink();
  const loaded: number[] = [];
  const loader = new ModelLoader(assets, sink, (def) => loaded.push(def), null, { concurrency });
  for (const [def, name] of wanted) loader.want(def, name);
  return { loader, fetched, textures, models, events, loaded, state };
}

const ARM = {
  "objects3d/units/armpw.s3o": "Arm_color.dds,arm_other.dds",
  "objects3d/units/armck.s3o": "arm_color.dds,arm_other.dds",
  "unittextures/arm_color.dds": "arm colour",
  "unittextures/arm_other.dds": "arm other",
};

const COR = {
  "objects3d/units/corak.s3o": "cor_color.dds,cor_other.dds",
  "unittextures/cor_color.dds": "cor colour",
  "unittextures/cor_other.dds": "cor other",
};

// Previews of the colour textures only.
const PREVIEWS = {
  "unittextures/arm_color.dds": "small arm colour",
  "unittextures/cor_color.dds": "small cor colour",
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

test("a model is drawn as soon as its file is in, its textures replace the stand-ins after", async () => {
  const run = load(ARM, [[5, "units/armpw.s3o"]]);
  await run.loader.settled();
  assert.deepEqual(run.events, [
    "model 5",
    "texture arm_color.dds=arm colour",
    "texture arm_other.dds=arm other",
  ]);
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

const ROCKET = { ...ARM, "objects3d/rocket.s3o": "arm_other.dds,arm_other.dds" };

test("a model expected is loaded after those wanted, before the textures drawn as previews", async () => {
  const run = load(ROCKET, [[5, "units/armpw.s3o"]], { previews: PREVIEWS });
  run.loader.expect(9, "rocket.s3o");
  run.loader.want(6, "units/armck.s3o");
  await run.loader.settled();
  assert.deepEqual(run.loaded, [5, 6, 9]);
  const order = ["preview:unittextures/Arm_color.dds", "objects3d/rocket.s3o"];
  const at = [...order, "unittextures/Arm_color.dds"].map((path) => run.fetched.indexOf(path));
  assert.deepEqual(
    at,
    at.toSorted((a, b) => a - b),
  );
});

test("a model expected and then wanted is loaded once, with the wanted ones", async () => {
  const run = load(ROCKET, [[5, "units/armpw.s3o"]]);
  run.loader.expect(9, "rocket.s3o");
  run.loader.want(9, "rocket.s3o");
  run.loader.want(6, "units/armck.s3o");
  await run.loader.settled();
  assert.deepEqual(run.loaded, [5, 9, 6]);
});

test("a model expected that is not there fails only once it is wanted", async () => {
  const run = load(ARM, []);
  run.loader.expect(9, "rocket.s3o");
  await run.loader.settled();
  assert.deepEqual(run.loader.stats.failed, []);
  run.loader.want(9, "rocket.s3o");
  await run.loader.settled();
  assert.equal(run.loader.stats.failed.length, 1);
});

test("a texture that cannot be read leaves the stand-in, and is not asked for again", async () => {
  const files = { ...ARM, "unittextures/arm_color.dds": "bad" };
  const run = load(files, [
    [5, "units/armpw.s3o"],
    [6, "units/armck.s3o"],
  ]);
  await run.loader.settled();
  assert.deepEqual([...run.textures.keys()], ["arm_other.dds"]);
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
  const read = "Arm_color.dds,arm_other.dds" + "arm colour" + "arm other";
  assert.deepEqual([files, bytes, models], [3, read.length, 1]);
  assert.ok(busyMs >= fetchMs);
  assert.ok(firstWantedAt !== null && lastLoadedAt !== null && lastLoadedAt >= firstWantedAt);
  assert.equal(run.loader.idle, true);
});

test("models first, a texture's preview before it is loaded whole after everything else", async () => {
  const run = load(
    { ...ARM, ...COR },
    [
      [5, "units/armpw.s3o"],
      [6, "units/corak.s3o"],
    ],
    { previews: PREVIEWS },
  );
  await run.loader.settled();
  assert.deepEqual(run.fetched, [
    "objects3d/units/armpw.s3o",
    "objects3d/units/corak.s3o",
    "preview:unittextures/Arm_color.dds",
    "unittextures/arm_other.dds", // no preview: whole at once
    "preview:unittextures/cor_color.dds",
    "unittextures/cor_other.dds",
    "unittextures/Arm_color.dds",
    "unittextures/cor_color.dds",
  ]);
  assert.deepEqual(run.textures.get("arm_color.dds"), "arm colour");
  assert.deepEqual([run.loader.stats.previews, run.loader.stats.textures], [2, 4]);
});

test("a model in view and its textures' previews come before the other models, no whole texture does", async () => {
  const { assets, fetched } = fakeAssets({ ...ARM, ...COR }, PREVIEWS);
  const loader = new ModelLoader(assets, fakeSink().sink, () => {});
  loader.want(5, "units/armpw.s3o");
  loader.want(7, "units/armck.s3o");
  loader.want(6, "units/corak.s3o", undefined, true);
  await loader.settled();
  assert.deepEqual(fetched.slice(0, 5), [
    "objects3d/units/armpw.s3o", // under way when the one in view was asked for
    "objects3d/units/corak.s3o",
    "preview:unittextures/cor_color.dds",
    "objects3d/units/armck.s3o",
    "preview:unittextures/Arm_color.dds",
  ]);
  assert.equal(loader.stats.textures, 4);
});

test("a model that waits comes before the others once it is in view", async () => {
  const { assets, fetched } = fakeAssets({ ...ARM, ...COR });
  const loader = new ModelLoader(assets, fakeSink().sink, () => {});
  loader.want(5, "units/armpw.s3o");
  loader.want(7, "units/armck.s3o");
  loader.want(6, "units/corak.s3o");
  loader.want(6, "units/corak.s3o", undefined, true);
  await loader.settled();
  assert.deepEqual(fetched.slice(0, 2), ["objects3d/units/armpw.s3o", "objects3d/units/corak.s3o"]);
  assert.equal(loader.stats.models, 3);
});

test("a preview that cannot be read: the texture is loaded whole at once", async () => {
  const run = load(ARM, [[5, "units/armpw.s3o"]], {
    previews: { "unittextures/arm_color.dds": "bad" },
  });
  await run.loader.settled();
  assert.deepEqual(run.events.slice(0, 2), ["model 5", "texture arm_color.dds=arm colour"]);
  assert.equal(run.loader.stats.previews, 0);
});

test("with a concurrency of three, up to three files are in flight", async () => {
  const files: Record<string, string> = {};
  const wanted: [number, string][] = [];
  for (let def = 0; def < 6; def++) {
    files[`objects3d/u${def}.s3o`] = `t${def}.dds,`;
    files[`unittextures/t${def}.dds`] = `t${def}`;
    wanted.push([def, `u${def}.s3o`]);
  }
  const run = load(files, wanted, { concurrency: 3 });
  await run.loader.settled();
  assert.equal(run.state.most, 3);
  assert.equal(run.loader.stats.models, 6);
  assert.equal(run.loader.stats.textures, 6);
  assert.equal(run.loader.idle, true);
});

test("a normal map is looked for next to the colour texture, by BAR's names", () => {
  assert.deepEqual(normalTextureNames("Arm_color.dds"), ["Arm_normal.dds", "Arm_color_normal.dds"]);
  assert.deepEqual(normalTextureNames("crab_tex.tga"), ["crab_tex_normal.dds"]);
  assert.deepEqual(normalTextureNames(""), []);
});

const WITH_NORMALS = { ...ARM, ...COR, "unittextures/arm_normal.dds": "arm normals" };

test("normal maps come after everything else, and only once they are wanted", async () => {
  const run = load(WITH_NORMALS, [[5, "units/armpw.s3o"]], { previews: PREVIEWS });
  await run.loader.settled();
  assert.equal(run.fetched.includes("unittextures/Arm_normal.dds"), false);
  run.loader.want(6, "units/corak.s3o");
  run.loader.normals = true;
  await run.loader.settled();
  assert.deepEqual(run.models.get(5), ["arm_color.dds", "arm_other.dds", "arm_normal.dds"]);
  const place = (path: string) => run.fetched.indexOf(path);
  assert.ok(place("unittextures/Arm_normal.dds") > place("unittextures/cor_other.dds"));
});

test("a normal map that cannot be fetched holds up no other file", async () => {
  const { assets } = fakeAssets(ARM);
  const fetch = async (path: string) => {
    if (path.includes("normal")) throw new Error("lost");
    return assets.fetch(path);
  };
  const loader = new ModelLoader({ ...assets, fetch }, fakeSink().sink, () => {});
  loader.normals = true;
  loader.want(5, "units/armpw.s3o");
  await loader.settled();
  loader.want(6, "units/armck.s3o");
  await loader.settled();
  assert.equal(loader.stats.models, 2);
  assert.equal(loader.stats.textureFailures.length, 1);
});

test("large files alone: a whole texture starts once nothing that shows more is under way", async () => {
  const { assets } = fakeAssets({ ...ARM, ...COR }, PREVIEWS, 3);
  let others = 0;
  const fetch = async (path: string) => {
    const large = path.endsWith("_color.dds");
    if (large) assert.equal(others, 0);
    others++;
    const bytes = await assets.fetch(path);
    others--;
    return bytes;
  };
  const limits = { concurrency: 3, largeAlone: true };
  const loader = new ModelLoader({ ...assets, fetch }, fakeSink().sink, () => {}, null, limits);
  loader.want(5, "units/armpw.s3o");
  loader.want(6, "units/corak.s3o");
  await loader.settled();
  assert.equal(loader.stats.textures, 4);
});

test("with normals on, a model's material gets its normal map; none is not a failure", async () => {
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
  const budget = new LoadBudget(10); // bytes a frame: each file here is 9 to 27 bytes
  const loader = new ModelLoader(assets, fakeSink().sink, () => {}, budget);
  loader.want(5, "units/armpw.s3o");
  const idle = () => new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 3; i++) await idle();
  const first = fetched.length;
  assert.ok(first >= 1 && first < 3, `${first} files before any frame`);
  for (let i = 0; i < 40 && !loader.idle; i++) {
    budget.frame();
    for (let j = 0; j < 3; j++) await idle();
  }
  assert.equal(loader.idle, true);
  assert.equal(fetched.length, 3);
});

test("a level's textures are previews, its normal map too, until sharpened", async () => {
  const files = { ...COR, "unittextures/cor_normal.dds": "cor normal" };
  const previews = { ...PREVIEWS, "unittextures/cor_normal.dds": "small cor normal" };
  const run = load(files, [], { previews });
  const dressed = await run.loader.dressed(5, ["cor_color.dds", "cor_other.dds"]);
  await run.loader.settled();
  assert.deepEqual(
    [...run.textures.values()],
    ["small cor colour", "cor other", "small cor normal"],
  );
  dressed?.sharpen(true);
  await run.loader.settled();
  assert.deepEqual([...run.textures.values()], ["cor colour", "cor other", "cor normal"]);
});

test("a level's textures are sharpened by their middle step first, where they have one", async () => {
  const run = load(COR, [], {
    previews: PREVIEWS,
    halves: { "unittextures/cor_color.dds": "half" },
  });
  const dressed = await run.loader.dressed(5, ["cor_color.dds", "cor_other.dds"]);
  const drawn = async (whole: boolean) => {
    dressed?.sharpen(whole);
    await run.loader.settled();
    return run.textures.get("cor_color.dds");
  };
  assert.equal(await drawn(false), "half");
  assert.equal(await drawn(true), "cor colour");
  assert.equal(await drawn(false), "cor colour");
});

test("textures one of which cannot be read dress no level", async () => {
  const { loader } = load(COR, []);
  assert.equal(await loader.dressed(5, ["cor_color.dds", "gone.dds"]), null);
});

// ARM and COR (with `more`) whose files of these names (`broken`) cannot be read: a loader, and what it asked for since.
function breakable(more: Record<string, string> = {}, limits: LoaderLimits = {}) {
  const { assets, fetched } = fakeAssets({ ...ARM, ...COR, ...more }, PREVIEWS, 8);
  const line = { broken: /./ as RegExp | null, missing: false };
  const read = (from: ModelAssets["fetch"]) => async (path: string) => {
    if (!line.broken?.test(path)) return from(path);
    fetched.push(`lost:${path}`);
    throw Object.assign(new Error("no connection"), { missing: line.missing });
  };
  const { sink, textures, models } = fakeSink();
  const preview = read(assets.preview as ModelAssets["fetch"]);
  const reads = { ...assets, fetch: read(assets.fetch), preview };
  const loader = new ModelLoader(reads, sink, () => {}, null, limits);
  const retry = () => {
    fetched.length = 0;
    loader.retryLost();
    return loader.settled();
  };
  return { loader, line, fetched, textures, models, retry };
}

test("models that could not be read are loaded once the connection is back, textures too", async () => {
  const { loader, line, textures, models, retry } = breakable();
  loader.want(5, "units/armpw.s3o");
  loader.want(6, "units/corak.s3o");
  await loader.settled();
  assert.equal(loader.stats.failed.length, 2);
  line.broken = null;
  await retry();
  assert.deepEqual([...models.keys()], [5, 6]);
  assert.equal(textures.get("cor_color.dds"), "cor colour");
  assert.deepEqual(loader.stats.failed, []);
});

test("while the connection is gone one lost file is asked for at a time, in turns", async () => {
  const { loader, fetched, retry } = breakable({}, { concurrency: 8 });
  loader.want(5, "units/armpw.s3o");
  loader.want(6, "units/corak.s3o");
  await loader.settled();
  const asked = [];
  for (let i = 0; i < 3; i++) {
    await retry();
    asked.push(...fetched);
  }
  const [arm, cor] = ["lost:objects3d/units/armpw.s3o", "lost:objects3d/units/corak.s3o"];
  assert.deepEqual(asked, [arm, cor, arm]);
  assert.equal(loader.stats.failed.length, 2);
});

test("a model that the host does not have is not asked for again", async () => {
  const { loader, line, fetched, retry } = breakable();
  line.missing = true;
  loader.want(5, "units/armpw.s3o");
  await loader.settled();
  await retry();
  assert.deepEqual(fetched, []);
  assert.equal(loader.stats.failed.length, 1);
});

test("a drawn model gets the textures that could not be read, their previews first", async () => {
  const { loader, line, fetched, textures, retry } = breakable();
  line.broken = /dds$/;
  loader.want(5, "units/armpw.s3o");
  await loader.settled();
  assert.equal(loader.stats.models, 1);
  assert.equal(textures.size, 0);
  line.broken = null;
  await retry();
  assert.deepEqual(fetched, [
    "preview:unittextures/Arm_color.dds",
    "unittextures/arm_other.dds",
    "unittextures/Arm_color.dds",
  ]);
  assert.deepEqual([...textures.values()], ["arm colour", "arm other"]);
  assert.deepEqual(loader.stats.textureFailures, []);
});

test("models drawn without their normal map get it, read once for all of them", async () => {
  const { loader, line, fetched, models, retry } = breakable({
    "unittextures/arm_normal.dds": "arm normals",
  });
  line.broken = null;
  loader.want(5, "units/armpw.s3o");
  loader.want(6, "units/armck.s3o");
  await loader.settled();
  line.broken = /./;
  loader.normals = true;
  await loader.settled();
  line.broken = null;
  await retry();
  const withNormals = ["arm_color.dds", "arm_other.dds", "arm_normal.dds"];
  assert.deepEqual([models.get(5), models.get(6)], [withNormals, withNormals]);
  assert.deepEqual(fetched, ["unittextures/Arm_normal.dds"]);
});

test("a level's textures that could not be read are read when it is dressed again", async () => {
  const { loader, line, textures } = breakable();
  const dressed = () => loader.dressed(5, ["cor_color.dds", "cor_other.dds"]);
  assert.equal(await dressed(), null);
  line.broken = null;
  loader.retryLost();
  (await dressed())?.sharpen(true);
  await loader.settled();
  assert.deepEqual([...textures.values()], ["cor colour", "cor other"]);
});

test("a model is handed over once what draws it is made", async () => {
  const { assets } = fakeAssets({ "objects3d/a.s3o": "" });
  const { sink, models } = fakeSink();
  let made = () => {};
  const ready = new Promise<void>((resolve) => {
    made = resolve;
  });
  const loader = new ModelLoader(assets, { ...sink, ready: () => ready }, () => {});
  loader.want(1, "a.s3o");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(models.size, 0);
  made();
  await loader.settled();
  assert.ok(models.has(1));
});

test("a model that cannot be drawn is told of as failed", async () => {
  const { assets } = fakeAssets({ "objects3d/a.s3o": "" });
  const { sink, models } = fakeSink();
  const ready = () => Promise.reject(new Error("no pipeline"));
  const loader = new ModelLoader(assets, { ...sink, ready }, () => {});
  loader.want(1, "a.s3o");
  await loader.settled();
  assert.equal(models.size, 0);
  assert.match(loader.stats.failed[0]?.reason ?? "", /no pipeline/);
});
