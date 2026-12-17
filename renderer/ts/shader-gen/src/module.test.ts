import assert from "node:assert/strict";
import { test } from "node:test";
import { emitModule, exportName } from "./module.ts";

// The module made from path -> text, imported.
async function moduleOf(texts: Record<string, string>): Promise<Record<string, string>> {
  const files = Object.entries(texts).map(([path, text]) => ({ path, text }));
  const source = emitModule(files, "make");
  return import(`data:text/javascript,${encodeURIComponent(source)}`);
}

test("a shader's constant is named after its file", () => {
  assert.equal(exportName("terrain.wgsl"), "TERRAIN_WGSL");
  assert.equal(exportName("include/fog-shade.glsl"), "FOG_SHADE_GLSL");
  assert.equal(exportName("minimap-dot.frag"), "MINIMAP_DOT_FRAG");
});

test("an include line becomes the included file's text, with its own includes", async () => {
  const module = await moduleOf({
    "main.vert": '#include "include/b.glsl"\nvoid main() {}\n',
    "include/b.glsl": '#include "a.glsl"\nB\n',
    "include/a.glsl": "A\n",
  });
  assert.equal(module.MAIN_VERT, "A\n\nB\n\nvoid main() {}\n");
  assert.equal(module.B_GLSL, "A\n\nB\n");
});

test("backslashes, backticks and placeholders are kept", async () => {
  const text = ["a\\b", "`c`", `$${"{d}"}`, ""].join("\n");
  assert.equal((await moduleOf({ "a.wgsl": text })).A_WGSL, text);
});

test("two files with one name are refused", () => {
  const files = [
    { path: "a.wgsl", text: "" },
    { path: "include/a.wgsl", text: "" },
  ];
  assert.throws(() => emitModule(files, "make"), /two shader files are named A_WGSL/);
});
