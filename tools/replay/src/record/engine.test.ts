import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { recordingEngine, requireSoundNode } from "./engine.ts";
import { archiveCache } from "./record.ts";

const wasmAt = (dir: string) => recordingEngine({ WASM_BUILD_DIR: dir });

function buildAt(dir: string): string {
  mkdirSync(dir);
  writeFileSync(join(dir, "spring-headless.js"), "");
  return dir;
}

test("two builds have archive caches of their own, though one Node starts both", () => {
  const root = mkdtempSync(join(tmpdir(), "engine-"));
  const [a, b] = ["a", "b"].map((name) => buildAt(join(root, name)));
  assert.equal(wasmAt(a).command, wasmAt(b).command);
  assert.equal(wasmAt(a).build, a);
  assert.notEqual(archiveCache(root, wasmAt(a).build), archiveCache(root, wasmAt(b).build));
});

test("this Node runs the build's script as the native engine would be run", () => {
  const build = buildAt(join(mkdtempSync(join(tmpdir(), "engine-")), "build"));
  const engine = wasmAt(build);
  assert.equal(engine.command, process.execPath);
  assert.deepEqual(engine.args, [
    join(build, "spring-headless.js"),
    "--isolation-dir",
    build,
    "--only-local",
  ]);
});

test("a folder without the engine's script is not a build", () => {
  const empty = mkdtempSync(join(tmpdir(), "engine-"));
  assert.throws(() => wasmAt(empty), /no spring-headless.js/);
});

test("this Node passes the wasm64 splat check", async () => {
  await requireSoundNode();
});
