import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempTree } from "../../tests/browser/src/testing.ts";
import { SiteBundler } from "./site-bundle.ts";
import { PageBuilder, WATCH_CODE_GLOBAL, watchCodeDefine } from "./site-pages.ts";

const P = "pages";
const PAGE = `<!doctype html>
<link rel="icon" href="icon.svg">
<link rel="manifest" href="app.webmanifest" crossorigin="use-credentials">
<link rel="stylesheet" href="../ui/ui.css">
<script type="module" async>import "./early.mjs";</script>
<script type="module">import { go } from "./main.mjs"; go();</script>`;

function repo() {
  return tempTree({
    [`${P}/w/index.html`]: PAGE,
    [`${P}/w/early.mjs`]: "fetch('/x');",
    [`${P}/w/main.mjs`]: "export const go = () => 1;",
    [`${P}/w/icon.svg`]: "<svg/>",
    [`${P}/w/app.webmanifest`]: JSON.stringify({ name: "x", icons: [{ src: "icon.svg" }] }),
    [`${P}/ui/ui.css`]: "a { color: red; }",
  });
}

async function built(root = repo()) {
  const bundler = new SiteBundler(root);
  const page = await new PageBuilder(root, bundler).page(`${P}/w/index.html`);
  return { root, bundler, page };
}

test("the page's scripts become hashed bundles, the async one stays async", async () => {
  const { page } = await built();
  assert.match(
    page.html,
    /<script type="module" async src="\/code\/w\/w-1-[A-Z2-7]{8}\.mjs"><\/script>/,
  );
  assert.match(page.html, /<script type="module" src="\/code\/w\/w-2-[A-Z2-7]{8}\.mjs"><\/script>/);
  assert.doesNotMatch(page.html, /import/);
});

test("a script marked data-inline stays in the page, bundled, and is no file", async () => {
  const root = tempTree({
    [`${P}/w/index.html`]:
      '<!doctype html><script type="module" async data-inline>import "./early.mjs";</script>',
    [`${P}/w/early.mjs`]: "fetch('/x');",
  });
  const bundler = new SiteBundler(root);
  const page = await new PageBuilder(root, bundler).page(`${P}/w/index.html`);
  assert.equal(page.html, '<!doctype html><script type="module" async>fetch("/x");</script>');
  assert.deepEqual([page.code, [...bundler.files.keys()]], [[], []]);
});

test("stylesheets and icons are linked by their hashed names", async () => {
  const { page } = await built();
  assert.match(page.html, /href="\/code\/ui\/ui-[A-Z2-7]{8}\.css"/);
  assert.match(page.html, /rel="icon" href="\/code\/w\/icon-[A-Z2-7]{8}\.svg"/);
});

test("the web manifest keeps its name and names the hashed icon", async () => {
  const { page, bundler } = await built();
  assert.match(page.html, /href="\/code\/w\/app\.webmanifest" crossorigin="use-credentials"/);
  const manifest = JSON.parse(
    new TextDecoder().decode(bundler.files.get(`${P}/w/app.webmanifest`)),
  );
  assert.match(manifest.icons[0].src, /^\.\/icon-[A-Z2-7]{8}\.svg$/);
});

test("a web manifest linked without the site's credentials is refused", async () => {
  const root = repo();
  const page = join(root, P, "w/index.html");
  const html = readFileSync(page, "utf8").replace(' crossorigin="use-credentials"', "");
  writeFileSync(page, html);
  await assert.rejects(built(root), /without crossorigin="use-credentials"/);
});

test("the page's code lists its bundles and stylesheets", async () => {
  const { page } = await built();
  assert.equal(page.code.length, 3);
  const define = JSON.parse(watchCodeDefine(page)[WATCH_CODE_GLOBAL] as string);
  assert.ok(define.every((path: string) => /^\.{1,2}\//.test(path)));
});

test("the watch page's code ahead holds the chunks its scripts import, once", async () => {
  const { page } = await built();
  const chunk = "code/chunks/chunk-A.mjs";
  const define = watchCodeDefine(page, [chunk, chunk])[WATCH_CODE_GLOBAL] as string;
  const code = JSON.parse(define) as string[];
  assert.equal(code.length, page.code.length + 1);
  assert.ok(code.some((path) => path.endsWith("chunks/chunk-A.mjs")));
});

// The built HTML of a page in folder w/ whose body is `body`.
async function builtWith(body: string) {
  const root = tempTree({ [`${P}/w/index.html`]: `<!doctype html>${body}` });
  const page = await new PageBuilder(root, new SiteBundler(root)).page(`${P}/w/index.html`);
  return page.html;
}

test("a link to another page names that page's address, its query and fragment kept", async () => {
  const html = await builtWith('<a href="../player/viewer/index.html?x=1#top">The engine</a>');
  assert.match(html, /<a href="\/replays\/engine\?x=1#top">The engine<\/a>/);
});

test("fragments of the page itself and other schemes are left as they are", async () => {
  const body = '<a href="#remove">r</a><a href="mailto:a@b.example">m</a>';
  assert.equal(await builtWith(body), `<!doctype html>${body}`);
});

test("a link to a file that is no page of the site is refused", async () => {
  await assert.rejects(
    builtWith('<a href="../player/replay/clear.html">x</a>'),
    /no page of the site/,
  );
});

test("the source page is left as it is", async () => {
  const { root } = await built();
  assert.equal(readFileSync(join(root, `${P}/w/index.html`), "utf8"), PAGE);
});

test("a site page goes under replays/ and names its code under code/, its manifest its address", async () => {
  const root = tempTree({
    [`${P}/player/watch/index.html`]: PAGE.replace(
      "app.webmanifest",
      "manifest.webmanifest",
    ).replace("../ui/", "../../ui/"),
    [`${P}/player/watch/early.mjs`]: "fetch('/x');",
    [`${P}/player/watch/main.mjs`]: "export const go = () => 1;",
    [`${P}/player/watch/icon.svg`]: "<svg/>",
    [`${P}/player/watch/manifest.webmanifest`]: JSON.stringify({
      start_url: "./index.html",
      scope: "./",
      icons: [{ src: "icon.svg" }],
    }),
    [`${P}/ui/ui.css`]: "a { color: red; }",
  });
  const bundler = new SiteBundler(root);
  const page = await new PageBuilder(root, bundler).page(`${P}/player/watch/index.html`);
  assert.equal(page.path, "replays/watch.html");
  assert.match(page.html, /src="\/code\/player\/watch\/watch-2-[A-Z2-7]{8}\.mjs"/);
  assert.match(page.html, /href="\/code\/ui\/ui-[A-Z2-7]{8}\.css"/);
  assert.match(page.html, /href="\/replays\/watch\.webmanifest"/);
  assert.ok(
    page.code.every((path) => path.startsWith("code/player/watch/") || path.startsWith("code/ui/")),
  );
  const manifest = JSON.parse(
    new TextDecoder().decode(bundler.files.get(`${P}/player/watch/manifest.webmanifest`)),
  );
  assert.equal(manifest.start_url, "./watch");
  assert.equal(manifest.scope, "./watch");
  assert.match(manifest.icons[0].src, /^\.\.\/code\/player\/watch\/icon-[A-Z2-7]{8}\.svg$/);
});
