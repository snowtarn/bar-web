import assert from "node:assert/strict";
import { test } from "node:test";
import { foldersUnder, links, pageFiles, specifiers } from "./page-imports.ts";

test("a module's imports, re-exports and dynamic imports are found", () => {
  const source = [
    'import { a } from "./a.mjs";',
    'import "../b/b.mjs";',
    'export { c } from "./c.mjs";',
    'const d = await import("../d/d.mjs");',
    'import {\n  e,\n  f,\n} from "../e/e.mjs";',
  ].join("\n");
  assert.deepEqual(specifiers(source), [
    "./a.mjs",
    "../b/b.mjs",
    "./c.mjs",
    "../d/d.mjs",
    "../e/e.mjs",
  ]);
});

test("a page's links are its href and src attributes", () => {
  assert.deepEqual(links('<link href="../ui/ui.css"><img src="icon.svg">'), [
    "../ui/ui.css",
    "icon.svg",
  ]);
});

// A small tree of pages in memory: path -> text.
const TREE: Record<string, string> = {
  "/p/watch/index.html":
    '<link href="../ui/ui.css"><script type="module">import "./watch.mjs";</script>',
  "/p/watch/watch.mjs": 'import { s } from "../sound/s.mjs";\nimport x from "../../../lib/x.js";',
  "/p/sound/s.mjs": 'export { t } from "./t.mjs";',
  "/p/sound/t.mjs": "",
  "/p/ui/ui.css": "",
  "/lib/x.js": "",
};

test("every folder a page reaches through its modules is found, outside ones left out", () => {
  const files = pageFiles("/p/watch/index.html", (f) => TREE[f] ?? "");
  assert.deepEqual(foldersUnder("/p", files), ["sound", "ui", "watch"]);
});

test("a folder in a package is named by its path under the pages", () => {
  const files = ["/p/player/watch/index.html", "/p/player/sound/s.mjs", "/p/ui/ui.css"];
  assert.deepEqual(foldersUnder("/p", files), ["player/sound", "player/watch", "ui"]);
});

test("a page's script named without ./ is followed; addresses with a scheme or root are not", () => {
  const tree: Record<string, string> = {
    "/p/viewer/index.html":
      '<script type="module" src="page.mjs"></script><link href="/site.json"><a href="https://x.example/">',
    "/p/viewer/page.mjs": 'import "../replay/entry.mjs";',
    "/p/replay/entry.mjs": "",
  };
  const files = pageFiles("/p/viewer/index.html", (f) => tree[f] ?? "");
  assert.deepEqual(foldersUnder("/p", files), ["replay", "viewer"]);
});
