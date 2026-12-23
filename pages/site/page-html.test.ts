import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inlineScriptHashes,
  inlineScriptTag,
  localLinks,
  moduleScripts,
  pageLinks,
  relinked,
  replaceTags,
  scriptTag,
} from "./page-html.ts";

const PAGE = `<link rel="icon" href="data:,">
<link rel="stylesheet" href="../ui/ui.css">
<link rel="preconnect" href="https://data.example/">
<link rel="preload" as="fetch" href="/views">
<script type="module" async>
  import { early } from "./early.mjs";
</script>
<script type="module" src="page.mjs"></script>`;

test("module scripts are read in order, inline and by address", () => {
  const [inline, bySrc] = moduleScripts(PAGE);
  assert.equal(inline?.async, true);
  assert.match(inline?.code ?? "", /import \{ early \}/);
  assert.equal(bySrc?.src, "page.mjs");
  assert.equal(bySrc?.async, false);
});

test("a render-blocking module script stays render-blocking once built", () => {
  const [script] = moduleScripts('<script type="module" src="r.mjs" blocking="render"></script>');
  assert.equal(script?.renderBlocking, true);
  assert.equal(
    scriptTag("./r-HASH.mjs", script),
    '<script type="module" blocking="render" src="./r-HASH.mjs"></script>',
  );
});

test("an inline script is named by the hash of exactly what its tag holds", () => {
  const html = `${inlineScriptTag("alert(1)", { async: true })}<script type="module" src="a.mjs"></script>`;
  // printf 'alert(1)' | openssl dgst -sha256 -binary | base64
  assert.deepEqual(inlineScriptHashes(html), [
    "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='",
  ]);
});

test("an inline script that would end its own tag is refused", () => {
  assert.throws(() => inlineScriptTag('x = "</script>"'), /end its own tag/);
});

test("a classic script is refused: the build bundles modules only", () => {
  assert.throws(() => moduleScripts("<script>alert(1)</script>"), /not a module script/);
});

test("a block of JSON data is no script", () => {
  const data = '<script type="application/json" id="site-config">{"a":"</b>"}</script>';
  assert.deepEqual(moduleScripts(`${data}<script type="module" src="a.mjs"></script>`).length, 1);
  assert.deepEqual(moduleScripts(data), []);
});

test("only links to local files count", () => {
  assert.deepEqual(
    localLinks(PAGE).map((l) => [l.rel, l.href]),
    [["stylesheet", "../ui/ui.css"]],
  );
});

test("only links to other local pages count as page links", () => {
  const html = `<a href="#remove">x</a> <a href="mailto:a@b.example">y</a>
<a href="https://other.example/">z</a> <a id="measure" href="../viewer/index.html">w</a>`;
  assert.deepEqual(
    pageLinks(html).map((l) => l.href),
    ["../viewer/index.html"],
  );
});

test("tags are replaced where they stand", () => {
  const [link] = localLinks(PAGE);
  const [inline] = moduleScripts(PAGE);
  const replaced = replaceTags(
    PAGE,
    new Map([
      [link?.tag ?? "", relinked(link as never, "../ui/ui-HASH.css")],
      [inline?.tag ?? "", scriptTag("./p-1-HASH.mjs", { async: true })],
    ]),
  );
  assert.match(replaced, /<link rel="stylesheet" href="..\/ui\/ui-HASH.css">/);
  assert.match(replaced, /<script type="module" async src=".\/p-1-HASH.mjs"><\/script>/);
  assert.doesNotMatch(replaced, /import \{ early \}/);
});

test("replacing a tag that is not in the page fails", () => {
  assert.throws(() => replaceTags(PAGE, new Map([["<b>", "<i>"]])), /not in the page/);
});
