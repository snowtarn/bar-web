import assert from "node:assert/strict";
import { SourceMap } from "node:module";
import { test } from "node:test";
import { build } from "esbuild";
import { symbolicate } from "./symbolicate.ts";

// A minified bundle of a two-line module, and its source map.
async function bundled() {
  const source = "export function shout(text) {\n  throw new Error(text.toUpperCase());\n}\n";
  const result = await build({
    stdin: { contents: source, sourcefile: "pages/shout.mjs" },
    minify: true,
    format: "esm",
    sourcemap: "external",
    write: false,
    outfile: "out.mjs",
  });
  const map = result.outputFiles.find((f) => f.path.endsWith(".map"));
  return new SourceMap(JSON.parse(map?.text ?? "{}"));
}

test("a bundle's place is followed by the source's", async () => {
  const map = await bundled();
  const text = "at shout (https://site.example/p/watch-2-ABCDEFGH.mjs:1:40)";
  const out = symbolicate(text, (path) => (path === "p/watch-2-ABCDEFGH.mjs" ? map : null));
  assert.match(out, /watch-2-ABCDEFGH\.mjs:1:40 \[pages\/shout\.mjs:\d+:\d+/);
});

test("places without a map stay as they are", () => {
  const text = "at x (https://site.example/p/a-ABCDEFGH.mjs:1:2)";
  assert.equal(
    symbolicate(text, () => null),
    text,
  );
});
