// The order models are asked for in, on a frame built from the conformance dump.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder } from "../frame/frame-builder.ts";
import type { LevelAssets } from "../models/level-loader.ts";
import type { ModelAssets } from "../models/model-loader.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import {
  AssetLoading,
  type AssetSinks,
  type CraterAssets,
  type IconAssets,
} from "./asset-loading.ts";

const DUMP = new URL("../../../../../tests/fixtures/conformance/cbb8.block.gz", import.meta.url);

// A frame looking closely at the last unit of the dump.
function closeUp(): FrameBuilder {
  const bytes = gunzipSync(readFileSync(DUMP));
  const b = new FrameBuilder(new InterfaceReader(bytes.buffer.slice(bytes.byteOffset), 0));
  const camera = new OrbitCamera();
  const size = { width: 640, height: 360, pixelRatio: 1 };
  camera.fit(0, 0, 8000, 8000, 0);
  b.build(1000, camera, size);
  const last = b.mirror.ids[b.mirror.count - 1] as number;
  camera.target.set(b.mirror.current.subarray(last * 4, last * 4 + 3));
  camera.distance = 600;
  b.build(1000, camera, size);
  return b;
}

const noSinks = { models: {} } as unknown as AssetSinks;

test("the models of the units in view are asked for before the others", async () => {
  const builder = closeUp();
  const fetched: string[] = [];
  const noFiles = {
    fetch: async (path: string) => {
      fetched.push(path);
      return null;
    },
  } as unknown as ModelAssets;
  const loading = new AssetLoading(builder, noSinks);
  loading.enableModels(noFiles, false, { bytesPerFrame: 0 });
  await loading.modelsSettled();
  const { units, unitDefs } = builder;
  const inView = new Set<string>();
  for (let i = 0; i < units.otherCount; i++)
    inView.add(`objects3d/${unitDefs[units.otherDef(i)]?.model}`);
  const asked = [...new Set(fetched.filter((path) => path.startsWith("objects3d/")))];
  assert.ok(inView.size > 0 && inView.size < asked.length);
  assert.deepEqual(new Set(asked.slice(0, inView.size)), inView);
});

// Every model is a triangle without textures.
const trianglesOnly = {
  fetch: async (path: string) => (path.endsWith(".s3o") ? new Uint8Array(1) : null),
  parseModel: () => ({
    pieces: [{ parent: -1, offset: [0, 0, 0], firstVertex: 0, vertexCount: 3 }],
    vertices: new Float32Array(24),
    indices: Uint32Array.of(0, 1, 2),
    textures: ["", ""],
  }),
} as unknown as ModelAssets;

test("levels of detail enabled once the models are drawn are looked up for each of them", async () => {
  const builder = closeUp();
  const models = { material: () => 0, setModel: () => {} };
  const loading = new AssetLoading(builder, { models, levels: {} } as unknown as AssetSinks);
  loading.enableModels(trianglesOnly, false, { bytesPerFrame: 0 });
  await loading.modelsSettled();
  const lookedUp: string[] = [];
  const known = new Proxy({}, { get: (_, path) => void lookedUp.push(String(path)) });
  loading.enableLevels({ index: { models: known } } as unknown as LevelAssets);
  const seen = builder.unitDefs[builder.units.otherDef(0)]?.model.toLowerCase();
  assert.ok(lookedUp.includes(`objects3d/${seen}`));
});

test("what a unit seen may fire is loaded after the units, before anything was fired", async () => {
  const builder = closeUp();
  const def = builder.units.otherDef(0);
  const { weapons } = builder.projectileModels;
  const last = weapons.names.length - 1; // none in flight
  weapons.modelsOf = (unit) => (unit === builder.unitDefs[def]?.name ? [last] : []);
  const fetched: string[] = [];
  const models = { material: () => 0, setModel: () => {} };
  const loading = new AssetLoading(builder, { models, levels: {} } as unknown as AssetSinks);
  const fetch = (path: string) => {
    fetched.push(path);
    return trianglesOnly.fetch(path);
  };
  loading.enableModels({ ...trianglesOnly, fetch }, false, { bytesPerFrame: 0 });
  await loading.modelsSettled();
  assert.equal(fetched.at(-1), `objects3d/${weapons.names[last]}`);
});

// A host that refuses every file until it is `reached`; without `file` it has none.
function hostWith(file: Uint8Array | null, reached = false) {
  const host = { reached, asked: 0 };
  const fetch = async () => {
    host.asked++;
    if (!host.reached) throw new Error("no connection");
    return file;
  };
  return { host, fetch };
}

const soon = () => new Promise((resolve) => setImmediate(resolve));

function iconsFrom({ host, fetch }: ReturnType<typeof hostWith>) {
  const builder = closeUp();
  const loading = new AssetLoading(builder, { setIconCell: () => {} } as unknown as AssetSinks);
  const decode = async () => ({ width: 1, height: 1, data: new Uint8Array(4) });
  loading.enableIcons({ fetch, decode } as IconAssets);
  return { host, loading, icons: builder.icons };
}

test("icons that could not be read are loaded once the host is back", async () => {
  const { host, loading, icons } = iconsFrom(hostWith(new Uint8Array(1)));
  await loading.iconsSettled();
  const wanted = loading.iconsFailed;
  assert.ok(wanted > 1);
  host.reached = true;
  loading.retryLost();
  await soon();
  assert.equal(icons.loaded, wanted);
  assert.equal(loading.iconsFailed, 0);
});

test("icons the host does not have are not asked for again", async () => {
  const { host, loading } = iconsFrom(hostWith(null, true));
  await loading.iconsSettled();
  const { asked } = host;
  loading.retryLost();
  await soon();
  assert.equal(host.asked, asked);
});

test("the atlases that could not be read are loaded once the host is back", async () => {
  const { host, fetch } = hostWith(new Uint8Array(1));
  const set: string[] = [];
  const loading = new AssetLoading(closeUp(), {
    setCraterAtlas: () => set.push("craters"),
    setPlateAtlas: () => set.push("plates"),
  } as unknown as AssetSinks);
  const assets = { fetch, parseAtlas: async () => ({}) } as unknown as CraterAssets;
  await Promise.all([loading.enableCraters(assets), loading.enableGroundPlates(assets, {})]);
  assert.deepEqual(set, []);
  host.reached = true;
  loading.retryLost();
  await soon();
  assert.deepEqual(set, ["craters", "plates"]);
});
