import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelMesh } from "../models/model-mesh.ts";
import { modelsUntil } from "./asset-loading.ts";

function recordingSink() {
  const calls: string[] = [];
  const sink = {
    hasTexture: () => false,
    addTexture: () => calls.push("addTexture"),
    material: () => {
      calls.push("material");
      return 3;
    },
    setModel: () => calls.push("setModel"),
  };
  return { sink, calls };
}

const use = (sink: ReturnType<typeof modelsUntil>) => {
  sink.addTexture("t", {} as never);
  sink.material(null, null);
  sink.setModel(1, {} as ModelMesh, 0);
};

test("models loaded before the backend is disposed reach it", () => {
  const { sink, calls } = recordingSink();
  use(modelsUntil(sink, () => false));
  assert.deepEqual(calls, ["addTexture", "material", "setModel"]);
});

test("models still loading when it is disposed reach nothing", () => {
  const { sink, calls } = recordingSink();
  const guarded = modelsUntil(sink, () => true);
  use(guarded);
  assert.deepEqual(calls, []);
  assert.equal(guarded.hasTexture("t"), true); // nothing to add
});
