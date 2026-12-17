import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { recordingEngine } from "./engine.ts";
import { archiveCache } from "./record.ts";

const wasmAt = (dir: string) => recordingEngine({ WASM_BUILD_DIR: dir });

test("two builds have archive caches of their own, though one wrapper starts both", () => {
  const root = mkdtempSync(join(tmpdir(), "engine-"));
  const [a, b] = ["a", "b"].map((name) => join(root, name));
  mkdirSync(a);
  mkdirSync(b);
  assert.equal(wasmAt(a).executable, wasmAt(b).executable);
  assert.equal(wasmAt(a).build, a);
  assert.notEqual(archiveCache(root, wasmAt(a).build), archiveCache(root, wasmAt(b).build));
});
