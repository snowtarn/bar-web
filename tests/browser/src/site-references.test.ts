import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  absentNames,
  absentProblem,
  addressOf,
  cacheProblem,
  checkFolder,
  ENTRY_POINTS,
  fetchRetrying,
  referencesOf,
  typeProblem,
} from "./site-references.ts";
import { tempTree } from "./testing.ts";

const P = "pages";
const KEEP = "public, max-age=31536000, immutable";

test("a page names its scripts, stylesheets and icons", () => {
  const html =
    '<link rel="stylesheet" href="../ui/a-AAAAAAAA.css"><script type="module" src="./m-BBBBBBBB.mjs"></script>';
  assert.deepEqual(referencesOf(`${P}/w/index.html`, html), [
    [`${P}/w/m-BBBBBBBB.mjs`],
    [`${P}/ui/a-AAAAAAAA.css`],
  ]);
});

test("a page's absolute paths are from the site's root, whatever the page's depth", () => {
  const html =
    '<link rel="stylesheet" href="/code/ui/a-AAAAAAAA.css"><script type="module" src="/code/w/m-BBBBBBBB.mjs"></script>';
  assert.deepEqual(referencesOf("replays/watch.html", html), [
    ["code/w/m-BBBBBBBB.mjs"],
    ["code/ui/a-AAAAAAAA.css"],
  ]);
});

test("a page names its link preview's picture by its path on the site", () => {
  const html = '<meta property="og:image" content="https://site.example/code/ui/c-AAAAAAAA.jpg">';
  assert.deepEqual(referencesOf("play.html", html), [["code/ui/c-AAAAAAAA.jpg"]]);
});

test("a script names its imports, lazy parts and workers", () => {
  const js =
    'import{a}from"../chunks/c-CCCCCCCC.mjs";import("../chunks/d-DDDDDDDD.mjs");new URL("./w-EEEEEEEE.js",import.meta.url)';
  assert.deepEqual(referencesOf(`${P}/w/m.mjs`, js), [
    [`${P}/chunks/c-CCCCCCCC.mjs`],
    [`${P}/chunks/d-DDDDDDDD.mjs`],
    [`${P}/w/w-EEEEEEEE.js`],
  ]);
});

test("a hashed name in a list may be relative to any entry page", () => {
  const [candidates] = referencesOf(`${P}/landing/l.mjs`, 'const c=["../watch/x-FFFFFFFF.mjs"]');
  assert.ok(candidates?.includes(`${P}/watch/x-FFFFFFFF.mjs`));
  assert.equal(candidates?.length, ENTRY_POINTS.length + 1);
});

test("site.json leads to the engine's manifest, and that to its script", () => {
  assert.deepEqual(
    referencesOf("site.json", '{"engine":{"versions":[{"manifest":"/engine/e/manifest.json"}]}}'),
    [["engine/e/manifest.json"]],
  );
  assert.deepEqual(referencesOf("engine/e/manifest.json", '{"engine":"spring-headless.js"}'), [
    ["engine/e/spring-headless.js"],
  ]);
});

test("site.json leads to the pages it names, the optional ones too", () => {
  assert.deepEqual(referencesOf("site.json", '{"pages":{"online":"/lobby","x":"/nowhere"}}'), [
    ["lobby.html"],
  ]);
});

test("a site with the online page has it checked", async () => {
  const online = site({ "site.json": '{"pages":{"online":"/lobby"}}' });
  assert.deepEqual(await checkFolder(online), ["missing: /lobby.html"]);
  writeFileSync(join(online, "lobby.html"), "<p>");
  assert.deepEqual(await checkFolder(online), []);
});

test("hashed files must be kept for good and nothing else may be", () => {
  assert.equal(cacheProblem(`${P}/w/m-BBBBBBBB.mjs`, KEEP), null);
  assert.equal(cacheProblem(`${P}/w/index.html`, "no-cache"), null);
  assert.match(cacheProblem(`${P}/w/m-BBBBBBBB.mjs`, "no-cache") ?? "", /hashed but not kept/);
  assert.match(cacheProblem(`${P}/w/m.mjs`, KEEP) ?? "", /not hashed but not asked again/);
});

const C = "code";

test("a page is asked for at its address, a folder's index at the folder", () => {
  assert.equal(addressOf("replays.html"), "/replays");
  assert.equal(addressOf("replays/watch.html"), "/replays/watch");
  assert.equal(addressOf(`${C}/watch/m-BBBBBBBB.mjs`), `/${C}/watch/m-BBBBBBBB.mjs`);
  assert.equal(addressOf(`${P}/watch/index.html`), `/${P}/watch/`);
});

// A built site: the pages at its root, the watch page's bundle, the given extra files and
// header rules.
function site(extra: Record<string, string> = {}, keep = `/${C}/watch/m-BBBBBBBB.mjs`) {
  return tempTree({
    _headers: `/*\n  Cache-Control: no-cache\n${keep}\n  ! Cache-Control\n  Cache-Control: ${KEEP}\n`,
    "replays/watch.html": `<script type="module" src="../${C}/watch/m-BBBBBBBB.mjs"></script>`,
    [`${C}/watch/m-BBBBBBBB.mjs`]: "export {};",
    "replays.html": "<p>",
    "replays/engine.html": "<p>",
    "embed/replay.html": "<p>",
    "embed/skirmish.html": "<p>",
    "embed/embed.mjs": "export {};",
    "404.html": "<p>",
    "play.html": "<p>",
    "site.json": "{}",
    "debug/config.json": "{}",
    ...extra,
  });
}

test("a sound site passes", async () => {
  assert.deepEqual(await checkFolder(site()), []);
});

test("a missing file, a file nothing reaches and a wrong lifetime are found", async () => {
  const broken = site(
    { "replays.html": '<link rel="stylesheet" href="gone.css">', "old.mjs": "" },
    "/none",
  );
  assert.deepEqual((await checkFolder(broken)).sort(), [
    `hashed but not kept for good: /${C}/watch/m-BBBBBBBB.mjs (no-cache)`,
    "missing: /gone.css",
    "reached by nothing: /old.mjs",
  ]);
});

test("robots.txt and sitemap.xml need no page to name them", async () => {
  const served = site({ "robots.txt": "User-agent: *", "sitemap.xml": "<urlset/>" });
  assert.deepEqual(await checkFolder(served), []);
});

test("each folder of hashed files gets one made-up name to ask for", () => {
  const reached = [
    `${P}/watch/index.html`,
    `${P}/watch/m-BBBBBBBB.mjs`,
    `${P}/watch/w-CCCCCCCC.js`,
  ];
  assert.deepEqual(absentNames(reached), [`${P}/watch/absent-AAAAAAAA.mjs`]);
});

test("a missing file must answer 404", () => {
  assert.equal(absentProblem("x/absent-AAAAAAAA.mjs", 404), null);
  assert.match(absentProblem("x/absent-AAAAAAAA.mjs", 200) ?? "", /answers 200/);
});

test("a hashed name of any hashed kind in the table is followed, a Lua file's too", () => {
  const [candidates] = referencesOf(
    `${P}/r/w.mjs`,
    'const f={"bridge.lua":"./lua/bridge-GGGGGGGG.lua"}',
  );
  assert.equal(candidates?.[0], `${P}/r/lua/bridge-GGGGGGGG.lua`);
});

test("a file must be served with its rule's type, parameters aside", () => {
  assert.equal(typeProblem(`${C}/r/b-GGGGGGGG.lua`, "text/plain; charset=utf-8"), null);
  assert.equal(typeProblem("replays.html", "text/html"), null);
  assert.equal(
    typeProblem(`${C}/r/b-GGGGGGGG.lua`, "text/x-lua"),
    `served as text/x-lua, not text/plain; charset=utf-8: /${C}/r/b-GGGGGGGG.lua`,
  );
  assert.match(typeProblem("a.bin", "application/octet-stream") ?? "", /no rule/);
});

test("a header file that gives a file another type than its rule is found", async () => {
  const keep = `/${C}/watch/m-BBBBBBBB.mjs\n  Content-Type: text/plain`;
  assert.deepEqual(await checkFolder(site({}, keep)), [
    `served as text/plain, not text/javascript; charset=utf-8: /${C}/watch/m-BBBBBBBB.mjs`,
  ]);
});

// A host answering with these statuses in turn (an Error: a failed connection).
function flakyHost(answers: (number | Error)[]) {
  const asked: string[] = [];
  const fetchFn = (async (url: URL | string) => {
    asked.push(String(url));
    const answer = answers.shift() ?? 200;
    if (answer instanceof Error) throw answer;
    return new Response("", { status: answer });
  }) as typeof fetch;
  return { asked, fetchFn };
}

const RETRY = { waitMs: 0, log: () => {} };

test("a server error or a failed connection is asked again, at most twice", async () => {
  const once = flakyHost([500]);
  assert.equal((await fetchRetrying("https://s.example/a", {}, { ...once, ...RETRY })).status, 200);
  assert.equal(once.asked.length, 2);
  const broken = flakyHost([new Error("reset"), 502]);
  assert.equal(
    (await fetchRetrying("https://s.example/a", {}, { ...broken, ...RETRY })).status,
    200,
  );
  const down = flakyHost([500, 503, 500, 200]);
  assert.equal((await fetchRetrying("https://s.example/a", {}, { ...down, ...RETRY })).status, 500);
  assert.equal(down.asked.length, 3);
});

test("any other answer is taken as it is: a 404 is never asked again", async () => {
  const host = flakyHost([404]);
  assert.equal((await fetchRetrying("https://s.example/a", {}, { ...host, ...RETRY })).status, 404);
  assert.equal(host.asked.length, 1);
});

test("a retry is logged", async () => {
  const logged: string[] = [];
  await fetchRetrying(
    "https://s.example/a",
    {},
    { ...flakyHost([500]), waitMs: 0, log: (l) => logged.push(l) },
  );
  assert.deepEqual(logged, ["https://s.example/a: HTTP 500; asking again (1 of 2)"]);
});

test("an engine's manifest leads to the pack of the engine's files", () => {
  const manifest = { engine: "e.js", pack: { url: "/code/engine/files-ABCDEFGH.pack" } };
  assert.deepEqual(referencesOf("engine/e/manifest.json", JSON.stringify(manifest)), [
    ["engine/e/e.js"],
    ["code/engine/files-ABCDEFGH.pack"],
  ]);
});
