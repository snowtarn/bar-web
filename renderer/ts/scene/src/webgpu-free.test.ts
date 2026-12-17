// The scene knows nothing of WebGPU, so that both backends share it as it is: no
// WebGPU type or global is named in any of its modules' code, but for the names of
// texture formats (TextureData's format), which both backends take as WebGPU
// names them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const SRC = new URL("./", import.meta.url);
const WEBGPU = /\bGPU(?!TextureFormat\b)[A-Z]\w*|navigator\.gpu/;
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;

// The package's modules (not tests or test helpers), as paths under src/.
function modules(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
    (path) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !path.startsWith("testing"),
  );
}

const namesWebGpu = (source: string) => WEBGPU.test(source.replace(COMMENT, ""));

test("the scene's modules name nothing of WebGPU", () => {
  const paths = modules();
  assert.ok(paths.length > 80);
  const naming = paths.filter((path) => namesWebGpu(readFileSync(new URL(path, SRC), "utf8")));
  assert.deepEqual(naming, []);
});

test("the check finds WebGPU in code, not in comments or texture formats", () => {
  assert.ok(namesWebGpu("let device: GPUDevice;"));
  assert.ok(namesWebGpu("const gpu = navigator.gpu;"));
  assert.ok(!namesWebGpu("// a GPUDevice\nlet format: GPUTextureFormat;"));
});
