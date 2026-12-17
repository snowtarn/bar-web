import assert from "node:assert/strict";
import { test } from "node:test";
import { gpuMemory } from "./gpu-memory.ts";

const SOURCES = {
  modelBytes: 1000,
  modelTextureBytes: 2000,
  groundBytes: 3000,
  paletteBytes: 400,
  frameBufferBytes: 50,
  canvas: { width: 10, height: 10, samples: 1 },
};

test("the estimate adds up its parts", () => {
  const m = gpuMemory(SOURCES);
  assert.equal(m.total, 1000 + 2000 + 3000 + 400 + 50 + 800);
  assert.deepEqual(m.parts[5], ["canvas", 800]);
});

test("the buffers that follow the frame are a part of their own", () => {
  assert.deepEqual(gpuMemory(SOURCES).parts[4], ["frame buffers", 50]);
});

test("a multisampled canvas counts each sample", () => {
  const m = gpuMemory({ ...SOURCES, canvas: { width: 10, height: 10, samples: 4 } });
  assert.deepEqual(m.parts[5], ["canvas", 3200]);
});
