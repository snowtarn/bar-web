import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "./fake-storage.mjs";
import { remember, settingValue, stored } from "./settings-store.mjs";

// A localStorage stand-in.

const RENDERER = { name: "renderer", allowed: ["auto", "webgpu", "webgl2"], fallback: "auto" };
const value = (query, storage) => settingValue(new URLSearchParams(query), RENDERER, storage);

test("the address wins over what is remembered", () => {
  assert.equal(value("renderer=webgl2", memoryStorage({ "bar-web.renderer": "webgpu" })), "webgl2");
});

test("without the address, the remembered choice", () => {
  assert.equal(value("", memoryStorage({ "bar-web.renderer": "webgpu" })), "webgpu");
});

test("nothing given: automatic", () => {
  assert.equal(value("", memoryStorage()), "auto");
});

test("values not allowed count as absent", () => {
  assert.equal(value("renderer=vulkan", memoryStorage({ "bar-web.renderer": "x" })), "auto");
});

test("remember keeps a choice under the prefix, and null forgets it", () => {
  const storage = memoryStorage();
  remember("overlay", "on", storage);
  assert.equal(stored("overlay", storage), "on");
  remember("overlay", null, storage);
  assert.equal(stored("overlay", storage), null);
});

test("a storage that throws is a storage that keeps nothing", () => {
  const refusing = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  };
  remember("renderer", "webgl2", refusing);
  assert.equal(stored("renderer", refusing), null);
});
