import assert from "node:assert/strict";
import { test } from "node:test";
import { WASM32, WASM64 } from "../../ui/engine-support.mjs";
import { engineMemory } from "./engine-memory.mjs";

class Memory {
  constructor(descriptor) {
    this.descriptor = descriptor;
  }
}

test("a 64-bit engine that has to stay small gets a memory of at most 4 GB", () => {
  const { wasmMemory } = engineMemory({ arch: WASM64, small: true }, Memory);
  assert.deepEqual(wasmMemory.descriptor, {
    initial: 2048n,
    maximum: 65536n,
    shared: true,
    address: "i64",
  });
});

test("every other engine makes its own memory", () => {
  assert.deepEqual(engineMemory({ arch: WASM64, small: false }, Memory), {});
  assert.deepEqual(engineMemory({ arch: WASM32, small: true }, Memory), {});
});
