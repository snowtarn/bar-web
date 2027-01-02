import assert from "node:assert/strict";
import { test } from "node:test";
import { missingHere } from "./able.mjs";

const env = ({ gpu = true, isolated = true, coarse = false, storage = true, memory = 8 } = {}) => ({
  WebAssembly,
  crossOriginIsolated: isolated,
  matchMedia: () => ({ matches: coarse }),
  navigator: {
    deviceMemory: memory,
    gpu: { requestAdapter: async () => (gpu ? {} : null) },
    storage: {
      getDirectory: async () => {
        if (!storage) throw new Error("refused");
      },
    },
  },
});
const missing = (device) => missingHere(new URLSearchParams(), env(device));

test("a browser with all it takes lacks nothing", async () => {
  assert.equal(await missing(), null);
  assert.equal(await missing({ coarse: true }), null);
});

test("each thing that is missing has its name", async () => {
  assert.equal(await missing({ isolated: false }), "isolated");
  assert.equal(await missing({ memory: 2 }), "memory");
  assert.equal(await missing({ gpu: false }), "graphics");
});

test("only a phone needs the browser's storage", async () => {
  assert.equal(await missing({ storage: false }), null);
  assert.equal(await missing({ storage: false, coarse: true }), "storage");
});
