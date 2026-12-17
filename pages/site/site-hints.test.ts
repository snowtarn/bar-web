import assert from "node:assert/strict";
import { test } from "node:test";
import { INLINE_CONFIG_ID } from "../shared/site-config.mjs";
import { configBlock, landingHints, staticImports, withHead } from "./site-hints.ts";

const text = (code: string) => new TextEncoder().encode(code);
const CONFIG = { version: 2, data: "https://data.example/replays-data/" } as const;

test("the configuration is a data block, not a script, with nothing that could end it", () => {
  const block = configBlock(JSON.stringify({ version: 2, source: "https://x.example/</script>" }));
  assert.match(block, new RegExp(`^<script type="application/json" id="${INLINE_CONFIG_ID}">`));
  assert.equal(block.match(/<\/script>/g)?.length, 1);
  assert.deepEqual(
    JSON.parse(block.replace(/^<[^>]*>|<\/script>$/g, "")).source,
    "https://x.example/</script>",
  );
});

test("static imports are followed through chunks, dynamic ones and other files are not", () => {
  const files = new Map([
    [
      "code/landing/a.mjs",
      text('import{x as y}from"../chunks/b.mjs";import"../chunks/c.mjs";import("../chunks/d.mjs")'),
    ],
    ["code/chunks/b.mjs", text('export{x};import{z}from"./e.mjs";import"./a-not-there.mjs"')],
    ["code/chunks/c.mjs", text("export const c=1")],
    ["code/chunks/d.mjs", text("export const d=1")],
    ["code/chunks/e.mjs", text('import"../landing/a.mjs"')],
  ]);
  assert.deepEqual(staticImports(files, "code/landing/a.mjs"), [
    "code/chunks/b.mjs",
    "code/chunks/e.mjs",
    "code/chunks/c.mjs",
  ]);
});

test("the landing page hints its chunks, the list's head and the data's host", () => {
  const hints = landingHints("replays.html", ["code/chunks/b.mjs"], CONFIG);
  assert.deepEqual(hints, [
    '<link rel="preconnect" href="https://data.example" crossorigin>',
    '<link rel="preconnect" href="https://data.example">',
    '<link rel="preload" as="fetch" href="https://data.example/replays-data/replays/list.json" crossorigin>',
    '<link rel="modulepreload" href="./code/chunks/b.mjs">',
  ]);
});

test("a site without data hints only its chunks", () => {
  assert.deepEqual(landingHints("replays.html", ["code/chunks/b.mjs"], { version: 2 }), [
    '<link rel="modulepreload" href="./code/chunks/b.mjs">',
  ]);
});

test("the tags go in the head, right after the title", () => {
  const html = "<title>T</title>\n<link rel=stylesheet href=a.css>";
  assert.equal(withHead(html, ["<i>"]), "<title>T</title>\n<i>\n<link rel=stylesheet href=a.css>");
  assert.throws(() => withHead("<p>", ["<i>"]), /title/);
});
