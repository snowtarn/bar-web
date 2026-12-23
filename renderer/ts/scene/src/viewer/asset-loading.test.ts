// The order models are asked for in, on a frame built from the conformance dump.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { OrbitCamera } from "../camera/orbit-camera.ts";
import { FrameBuilder } from "../frame/frame-builder.ts";
import type { ModelAssets } from "../models/model-loader.ts";
import { InterfaceReader } from "../reader/interface-reader.ts";
import { AssetLoading, type AssetSinks } from "./asset-loading.ts";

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
