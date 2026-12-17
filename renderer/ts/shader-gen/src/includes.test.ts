import assert from "node:assert/strict";
import { test } from "node:test";
import { includeOrder, includes, type ShaderFile } from "./includes.ts";

// Shader files from path -> text.
function files(texts: Record<string, string>): ShaderFile[] {
  return Object.entries(texts).map(([path, text]) => ({ path, text }));
}

const paths = (list: ShaderFile[]) => list.map((f) => f.path);

test("an include names a file relative to the including file", () => {
  const [file] = files({ "lib/b.glsl": '#include "a.glsl"\n#include "../c.glsl"\nB\n' });
  assert.deepEqual(includes(file as ShaderFile), ["lib/a.glsl", "c.glsl"]);
});

test("files come after the files they include", () => {
  const list = files({
    "main.wgsl": '#include "lib/b.wgsl"\nmain\n',
    "lib/b.wgsl": '#include "a.wgsl"\nB\n',
    "lib/a.wgsl": "A\n",
  });
  assert.deepEqual(paths(includeOrder(list)), ["lib/a.wgsl", "lib/b.wgsl", "main.wgsl"]);
});

test("an include of a missing file is refused", () => {
  const list = files({ "main.wgsl": '#include "gone.wgsl"\n' });
  assert.throws(() => includeOrder(list), /no shader file gone\.wgsl, included by main\.wgsl/);
});

test("a file a shader reaches twice is refused", () => {
  const list = files({
    "main.wgsl": '#include "a.wgsl"\n#include "b.wgsl"\n',
    "a.wgsl": "A\n",
    "b.wgsl": '#include "a.wgsl"\n',
  });
  assert.throws(() => includeOrder(list), /main\.wgsl reaches a\.wgsl twice/);
});
