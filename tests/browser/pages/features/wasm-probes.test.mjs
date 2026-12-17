import assert from "node:assert/strict";
import { test } from "node:test";
import { probeWasm } from "./wasm-probes.mjs";

test("every probe module validates on the Node this repository requires", () => {
  const found = probeWasm();
  for (const [name, supported] of Object.entries(found)) {
    assert.equal(supported, true, `${name}: ${supported}`);
  }
});

test("a module that is not wasm does not validate", () => {
  assert.deepEqual(probeWasm({ junk: new Uint8Array([1, 2, 3]) }), { junk: false });
});
