import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { checkFolder } from "../../tests/browser/src/site-references.ts";
import { BRIDGE_FILES } from "../player/barui/luaui-barui.mjs";
import { DEFAULT_RELAY } from "../shared/online-use.mjs";
import { checkedSiteConfig } from "../shared/site-config.mjs";
import {
  buildSite,
  checkFileRules,
  headersFile,
  ISOLATED,
  keptLayoutProblems,
  siteFiles,
} from "./build-site.ts";
import { inlineScriptHashes, moduleScripts } from "./page-html.ts";
import { headersFor, parseHeaders } from "./site-headers.ts";
import { enginePolicy, releaseOf, siteConfig } from "./site-json.ts";

const REPO = resolve(import.meta.dirname, "../..");

test("the configuration names the data address and the landing page", () => {
  assert.deepEqual(JSON.parse(siteConfig({ data: "https://data.example/" })), {
    version: 2,
    data: "https://data.example/",
    home: "/replays",
    pages: { watch: "/replays/watch", engine: "/replays/engine", skirmish: "/play" },
  });
});

test("a site with BAR online names its page", () => {
  const config = JSON.parse(siteConfig({ data: "https://data.example/", online: true }));
  assert.equal(config.pages.online, "/lobby");
  assert.equal(config.pages.room, "/room");
});

test("a site names where a replay's events are only when asked to", () => {
  const data = "https://data.example/";
  const replayEvents = "/api/replays/events";
  assert.equal(JSON.parse(siteConfig({ data })).replayEvents, undefined);
  assert.equal(JSON.parse(siteConfig({ data, replayEvents })).replayEvents, replayEvents);
  assert.throws(() => siteConfig({ data, replayEvents: "https://other.example/" }), /replayEvents/);
});

test("a site names where replays are converted only when asked to", () => {
  const data = "https://data.example/";
  const conversions = "/api/conversions";
  assert.equal(JSON.parse(siteConfig({ data })).conversions, undefined);
  assert.equal(JSON.parse(siteConfig({ data, conversions })).conversions, conversions);
  assert.throws(() => siteConfig({ data, conversions: "https://evil.example/" }), /conversions/);
});

test("a site names its finer models' folder only when they are elsewhere", () => {
  const data = "https://data.example/";
  const finerModels = "https://data.example/finer-models/";
  assert.equal(JSON.parse(siteConfig({ data })).finerModels, undefined);
  assert.equal(JSON.parse(siteConfig({ data, finerModels })).finerModels, finerModels);
  assert.throws(() => siteConfig({ data, finerModels: "/finer-models/" }), /finerModels/);
});

test("the data address must be https and a folder", () => {
  assert.throws(() => siteConfig({ data: "http://data.example/" }), /https/);
  assert.throws(() => siteConfig({ data: "https://data.example/data" }), /not a folder/);
  assert.doesNotThrow(() => siteConfig({ data: "http://127.0.0.1:8150/" }));
});

test("usage statistics are named only when asked for", () => {
  const token = "0123456789abcdef0123456789abcdef";
  const config = (usage = {}) => JSON.parse(siteConfig({ data: "https://data.example/", usage }));
  assert.equal(config().usage, undefined);
  assert.deepEqual(config({ events: "https://api.example/events" }).usage, {
    events: "https://api.example/events",
  });
  assert.deepEqual(config({ events: "https://api.example/events", webAnalytics: token }).usage, {
    events: "https://api.example/events",
    webAnalytics: token,
  });
});

test("events and the views' address are paths on the site", () => {
  const usage = JSON.parse(
    siteConfig({ data: "https://data.example/", usage: { events: "/v1/logs", views: "/views" } }),
  ).usage;
  assert.deepEqual(usage, { events: "/v1/logs", views: "/views" });
  assert.throws(() =>
    siteConfig({
      data: "https://data.example/",
      usage: { views: "https://elsewhere.example/views" },
    }),
  );
});

test("the usage options are refused unless well formed", () => {
  const config = (usage: object) => () => siteConfig({ data: "https://data.example/", usage });
  assert.throws(config({ events: "http://api.example/events" }), /https/);
  assert.doesNotThrow(config({ webAnalytics: "0".repeat(32) }));
  assert.throws(config({ events: "https://api.example/events", webAnalytics: "x" }), /token/);
});

const KEPT = "public, max-age=31536000, immutable";
const SITE = checkedSiteConfig({ data: "https://data.example/" });
const WATCH = "code/player/watch";

// The Cache-Control the built site's header file gives `path`.
function cacheOf(hashed: string[], path: string) {
  return headersFor(parseHeaders(headersFile(hashed, SITE)), path)["cache-control"];
}

const CHUNKS = "code/chunks";
const ENGINE = "engine/2026.09.03-i12-0123456789ab";

test("everything under code/ is kept for good", () => {
  const hashed = [`${WATCH}/watch-2-ABCDEFGH.mjs`, `${CHUNKS}/src-ABCDEFGH.mjs`];
  assert.equal(cacheOf(hashed, `/${WATCH}/watch-2-ABCDEFGH.mjs`), KEPT);
  assert.equal(cacheOf(hashed, `/${CHUNKS}/src-ABCDEFGH.mjs`), KEPT);
});

test("each hashed file is served with its type from the table: Lua as plain text", () => {
  const hashed = [`code/player/barui/lua/bridge-ABCDEFGH.lua`, `${CHUNKS}/src-ABCDEFGH.mjs`];
  const typeOf = (path: string) =>
    headersFor(parseHeaders(headersFile(hashed, SITE)), path)["content-type"];
  assert.equal(typeOf("/code/player/barui/lua/bridge-ABCDEFGH.lua"), "text/plain; charset=utf-8");
  assert.equal(typeOf(`/${CHUNKS}/src-ABCDEFGH.mjs`), "text/javascript; charset=utf-8");
  assert.equal(typeOf("/replays/watch"), undefined); // the host's own type
});

test("the engines' scripts are kept for good, their manifests asked again", () => {
  const hashed = [`${ENGINE}/spring-headless.js`, `${ENGINE}/wasm32/spring-headless.js`];
  assert.equal(cacheOf(hashed, `/${ENGINE}/spring-headless.js`), KEPT);
  assert.equal(cacheOf(hashed, `/${ENGINE}/wasm32/spring-headless.js`), KEPT);
  assert.equal(cacheOf(hashed, `/${ENGINE}/manifest.json`), "no-cache");
});

test("exactly the hashed files must be kept for good", () => {
  const fine = [`${CHUNKS}/src-ABCDEFGH.mjs`, `${ENGINE}/spring-headless.js`, "site.json"];
  assert.deepEqual(keptLayoutProblems(fine), []);
  assert.deepEqual(keptLayoutProblems(["icons/logo-ABCDEFGH.svg", `${WATCH}/watch.mjs`]), [
    "hashed but not kept: icons/logo-ABCDEFGH.svg",
    `kept but not hashed: ${WATCH}/watch.mjs`,
  ]);
});

test("pages, the configuration and anything not named hashed are asked again", () => {
  const hashed = [`${WATCH}/watch-2-ABCDEFGH.mjs`];
  for (const path of ["/replays/watch", "/site.json", "/replays/watch.webmanifest"])
    assert.equal(cacheOf(hashed, path), "no-cache", path);
});

test("the header file's rules do not grow with the number of hashed files", () => {
  const hashed = Array.from({ length: 400 }, (_, i) => `${WATCH}/f${i}-ABCDEFGH.mjs`);
  const rules = headersFile(hashed, SITE)
    .split("\n")
    .filter((line) => line.startsWith("/"));
  assert.ok(rules.length <= 36, `${rules.length} rules`);
});

// site.json's engine with the one engine `entry` (its version 2026.09.03).
const oneEngine = (entry: {
  build: string;
  manifest: string;
  barb?: { build: string; manifest: string };
}) => ({
  versions: [{ version: "2026.09.03", ...entry }],
});

test("the configuration names the engines and their index when the site has one, else neither", () => {
  const engine = oneEngine({
    build: "https://data.example/engine/v/",
    manifest: "/engine/v/manifest.json",
  });
  assert.deepEqual(JSON.parse(siteConfig({ data: "https://data.example/", engine })).engine, {
    ...engine,
    index: "https://data.example/replays/engine.json",
  });
  assert.equal(JSON.parse(siteConfig({ data: "https://data.example/" })).engine, undefined);
});

test("the configuration names the engine with BARb beside the engine of its version", () => {
  const barb = { build: "https://data.example/engine/b/", manifest: "/engine/b/manifest.json" };
  const engine = oneEngine({
    build: "https://data.example/engine/v/",
    manifest: "/engine/v/manifest.json",
    barb,
  });
  const written = JSON.parse(siteConfig({ data: "https://data.example/", engine })).engine;
  assert.deepEqual(written.versions[0].barb, barb);
});

test("the configuration refuses engines that are not newest first, or a version twice", () => {
  const entry = { build: "https://data.example/engine/v/", manifest: "/engine/v/manifest.json" };
  const versions = (...names: string[]) => ({
    versions: names.map((version) => ({ version, ...entry })),
  });
  assert.doesNotThrow(() =>
    siteConfig({ data: "https://data.example/", engine: versions("2026.11.10", "2026.09.03") }),
  );
  assert.throws(
    () =>
      siteConfig({ data: "https://data.example/", engine: versions("2026.09.03", "2026.11.10") }),
    /newest first/,
  );
  assert.throws(
    () =>
      siteConfig({ data: "https://data.example/", engine: versions("2026.09.03", "2026.09.03") }),
    /twice/,
  );
});

test("the engine's script runs under the engine page's policy, which names no engine folder", () => {
  const entry = { build: "https://data.example/engine/v/", manifest: "/engine/v/manifest.json" };
  const engine = oneEngine(entry);
  const moved = oneEngine({ ...entry, manifest: "/engine/w/manifest.json" });
  const policy = enginePolicy(siteConfig({ data: "https://data.example/", engine }));
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.equal(enginePolicy(siteConfig({ data: "https://data.example/", engine: moved })), policy);
});

test("an engine with BARb alone is refused", async () => {
  await assert.rejects(
    buildSite(REPO, "/nonexistent/site", {
      data: ["https://data.example/"],
      builds: { barbs: ["https://data.example/b/"] },
    }),
    /needs the engine of its version too/,
  );
});

// The embedded skirmish has the headers too, in a rule of its own (site-policy.test.ts).
const OTHERS = 1;

test("only the engine page, its workers and the engine's script are cross-origin isolated", () => {
  assert.equal(SITE.pages?.online, undefined);
  const headers = headersFile([], SITE);
  for (const path of ISOLATED)
    assert.ok(
      headers.includes(
        `${path}\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n`,
      ),
      path,
    );
  assert.equal(headers.match(/Cross-Origin-Embedder-Policy/g)?.length, ISOLATED.length + OTHERS);
  assert.ok(!ISOLATED.some((p) => p.includes("watch") || p.includes("landing")));
});

test("with BAR online its page is cross-origin isolated too: it frames the engine pages", () => {
  const online = { ...SITE, pages: { ...SITE.pages, online: "/lobby" } };
  const headers = headersFile([], online);
  for (const path of ["/lobby", "/room", "/room/*", "/games"])
    assert.ok(headers.includes(`${path}\n  Cross-Origin-Opener-Policy: same-origin\n`), path);
  assert.equal(
    headers.match(/Cross-Origin-Embedder-Policy/g)?.length,
    ISOLATED.length + OTHERS + 5,
  );
});

test("the Web Analytics token may come alone: the beacon without the page's own events", () => {
  const token = "0123456789abcdef0123456789abcdef";
  assert.deepEqual(
    JSON.parse(siteConfig({ data: "https://data.example/", usage: { webAnalytics: token } })).usage,
    {
      webAnalytics: token,
    },
  );
});

test("the feedback form's address is a path on the site or https, and absent unless given", () => {
  const feedback = (address?: string) =>
    JSON.parse(siteConfig({ data: "https://data.example/", feedback: address })).feedback;
  assert.equal(feedback(), undefined);
  assert.equal(feedback("/feedback"), "/feedback");
  assert.equal(feedback("https://api.example/feedback"), "https://api.example/feedback");
  assert.throws(() => feedback("//elsewhere.example/feedback"));
  assert.throws(() => feedback("http://api.example/feedback"), /https/);
  assert.throws(() => feedback("http://127.0.0.1:8080/feedback"), /https/); // the form refuses it
  assert.throws(() => feedback("https://u:p@api.example/feedback"), /login/);
});

test("the source address is https, and absent unless given", () => {
  const source = (address?: string) =>
    JSON.parse(siteConfig({ data: "https://data.example/", source: address })).source;
  assert.equal(source(), undefined);
  assert.equal(source("https://code.example/bar-web"), "https://code.example/bar-web");
  assert.throws(() => source("/source"));
  assert.throws(() => source("http://code.example/bar-web"), /https/);
  assert.throws(() => source("https://u:p@code.example/bar-web"), /login/);
});

// A built site (the whole repository's pages bundled), once for the tests below: built as
// production is, with its public origin and BAR online.
const DATA = "https://data.example/";
const ORIGIN = "https://site.example";
let built: Promise<{ out: string; page: (path: string) => string }> | undefined;
function builtSite() {
  built ??= (async () => {
    const out = join(mkdtempSync(join(tmpdir(), "built-site-")), "site");
    const maps = `${out}.maps`;
    const usage = { views: "/views" };
    await buildSite(REPO, out, { data: [DATA], usage, maps, indexable: ORIGIN, online: true });
    return { out, page: (path: string) => readFileSync(join(out, path), "utf8") };
  })();
  return built;
}

test("every page carries the site's configuration as a block of data", async () => {
  const site = await builtSite();
  const config = JSON.parse(site.page("site.json"));
  for (const path of [
    "replays.html",
    "replays/watch.html",
    "replays/engine.html",
    "play.html",
    "lobby.html",
  ]) {
    const block = /<script type="application\/json" id="site-config">(.*)<\/script>/.exec(
      site.page(path),
    );
    assert.deepEqual(JSON.parse(block?.[1] ?? "null"), config, path);
  }
});

test("every page but the watch page shows the site's card when linked", async () => {
  const { out, page } = await builtSite();
  const image = (path: string) =>
    /<meta property="og:image" content="([^"]+)">/.exec(page(path))?.[1];
  const card = image("replays.html") ?? "";
  assert.match(card, /^https:\/\/site\.example\/code\/ui\/link-card-\w+\.jpg$/);
  assert.ok(existsSync(join(out, new URL(card).pathname)));
  for (const path of ["play.html", "lobby.html", "room.html"])
    assert.equal(image(path), card, path);
  assert.equal(image("replays/watch.html"), undefined);
});

test("BAR online is on an indexed site when built with it, unlinked and not in the sitemap", async () => {
  const { page } = await builtSite();
  assert.equal(JSON.parse(page("site.json")).pages.online, "/lobby");
  assert.ok(page("lobby.html").length > 0);
  assert.doesNotMatch(page("sitemap.xml"), /lobby|online/);
  for (const path of ["replays.html", "replays/watch.html", "play.html"])
    assert.doesNotMatch(page(path), /href="\/(lobby|online)/, path);
  assert.match(page("_redirects"), /^\/online \/lobby 301$/m);
  const online = headersFor(parseHeaders(page("_headers")), "/lobby");
  const relay = DEFAULT_RELAY.replace(/^https:/, "wss:");
  assert.ok(online["content-security-policy"]?.includes(relay));
});

test("the landing page starts its chunks, its list's head and the data's host with the HTML", async () => {
  const html = (await builtSite()).page("replays.html");
  assert.match(html, /<link rel="preconnect" href="https:\/\/data.example" crossorigin>/);
  assert.match(
    html,
    /<link rel="preload" as="fetch" href="https:\/\/data.example\/replays\/list.json" crossorigin>/,
  );
  const chunks = [...html.matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(chunks.length > 0);
  for (const chunk of chunks) assert.ok(existsSync(join((await builtSite()).out, chunk as string)));
});

test("the hints come before the page's styles and scripts", async () => {
  const html = (await builtSite()).page("replays.html");
  const at = (text: string) => html.indexOf(text);
  assert.ok(at('rel="preload"') < at('rel="stylesheet"'));
  assert.ok(at('rel="modulepreload"') < at('<script type="module"'));
});

test("a page's data block is no script the policy has to allow", async () => {
  const { page } = await builtSite();
  const headers = parseHeaders(page("_headers"));
  assert.doesNotMatch(page("_headers"), /unsafe-inline|nonce-/);
  const hashes = inlineScriptHashes(page("replays.html"));
  const named = (headersFor(headers, "/replays")["content-security-policy"] ?? "").match(
    /'sha256-/g,
  );
  assert.equal(named?.length, hashes.length);
});

test("every page watches its own files from the first line on, which its policy allows by hash", async () => {
  const { page } = await builtSite();
  const headers = parseHeaders(page("_headers"));
  const pages = { "/replays": "replays.html", "/play": "play.html", "/lobby": "lobby.html" };
  for (const [path, file] of Object.entries(pages)) {
    const [first] = moduleScripts(page(file));
    assert.ok(first?.first, path);
    assert.ok(page(file).indexOf(first?.tag ?? "") < page(file).indexOf("<link"), path);
    const policy = headersFor(headers, path)["content-security-policy"] ?? "";
    assert.ok(policy.includes(inlineScriptHashes(page(file))[0] ?? "none"), path);
  }
});

test("each page has one script it cannot start without", async () => {
  const { page } = await builtSite();
  for (const file of ["replays.html", "replays/watch.html", "play.html", "room.html"])
    assert.equal(moduleScripts(page(file)).filter(({ entry }) => entry).length, 1, file);
});

test("the watch page carries its early fetch, which its policy alone allows by hash", async () => {
  const { page } = await builtSite();
  const headers = parseHeaders(page("_headers"));
  const policy = (path: string) => headersFor(headers, path)["content-security-policy"] ?? "";
  const hashes = inlineScriptHashes(page("replays/watch.html"));
  assert.equal(hashes.length, 2);
  for (const path of ["/replays/watch", `/replays/watch/${"0".repeat(32)}`])
    assert.ok(policy(path).includes(` ${hashes.join(" ")}`), path);
  assert.ok(!policy("/play").includes(hashes[1] ?? ""));
  assert.doesNotMatch(policy("/code/player/watch/player-worker-ABCDEFGH.js"), /sha256-/);
});

test("the watch page connects to the data's host with the HTML", async () => {
  const html = (await builtSite()).page("replays/watch.html");
  const at = (text: string) => html.indexOf(text);
  assert.ok(at('<link rel="preconnect" href="https://data.example" crossorigin>') > 0);
  assert.ok(at('rel="preconnect"') < at('rel="stylesheet"'));
});

test("a built page can be read again by the checks: its data block is no classic script", async () => {
  const { page } = await builtSite();
  for (const path of ["replays.html", "replays/watch.html", "replays/engine.html", "play.html"])
    assert.doesNotThrow(() => moduleScripts(page(path)), path);
});

test("the built site passes the reference check the hosted checks run", async () => {
  const { out } = await builtSite();
  assert.deepEqual(await checkFolder(out), []);
});

test("the pages name their files by absolute paths, so that /replays/watch/<id> works", async () => {
  const { page } = await builtSite();
  for (const path of ["replays/watch.html", "replays/engine.html", "play.html", "lobby.html"]) {
    const refs = [...page(path).matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1] as string);
    assert.ok(refs.length > 0);
    assert.deepEqual(
      refs.filter((ref) => !/^(\/|https?:)/.test(ref)),
      [],
      path,
    );
  }
});

test("the replay pages are served for the address of any replay", async () => {
  const { page } = await builtSite();
  assert.match(page("_redirects"), /^\/replays\/watch\/\* \/replays\/watch 200$/m);
  assert.match(page("_redirects"), /^\/replays\/engine\/\* \/replays\/engine 200$/m);
  assert.match(page("_headers"), /^\/replays\/watch\/\*$/m);
});

test("the simulation worker fetches each of the UI bridge's files from where the site has it", async () => {
  const { out, page } = await builtSite();
  const folder = "code/player/replay";
  const worker = readdirSync(join(out, folder)).find((f) => /^sim-worker-\w+\.mjs$/.test(f));
  assert.ok(worker, "the simulation worker's bundle");
  const code = page(`${folder}/${worker}`);
  for (const file of BRIDGE_FILES) {
    const [name, extension] = file.split(".");
    const url = new RegExp(`"(\\.{1,2}/[^"]*/${name}-[A-Z2-7]{8}\\.${extension})"`).exec(code)?.[1];
    assert.ok(url, `${file} named in the worker`);
    assert.ok(existsSync(join(out, dirname(`${folder}/${worker}`), url)), `${file} at ${url}`);
  }
});

test("every file of the built site has a rule of the table", async () => {
  const { out } = await builtSite();
  assert.ok(siteFiles(out).length > 40);
  assert.doesNotThrow(() => checkFileRules(out));
});

test("a built site with a file of an unknown kind is refused", () => {
  const root = mkdtempSync(join(tmpdir(), "file-rules-"));
  writeFileSync(join(root, "site.json"), "{}");
  assert.doesNotThrow(() => checkFileRules(root));
  writeFileSync(join(root, "data-ABCDEFGH.bin"), "");
  assert.throws(() => checkFileRules(root), /no rule for \.bin: \/data-ABCDEFGH\.bin/);
});

test("a release changes with any file the site serves and with its configuration", () => {
  const files = (text: string) => new Map([["replays.html", new TextEncoder().encode(text)]]);
  const release = releaseOf(files("<p>"), "{}");
  assert.match(release, /^[A-Z2-7]{8}$/);
  assert.equal(releaseOf(files("<p>"), "{}"), release);
  assert.notEqual(releaseOf(files("<b>"), "{}"), release);
  assert.notEqual(releaseOf(files("<p>"), '{"data":1}'), release);
});

test("the built site names its release in site.json, so every page carries it", async () => {
  const { page } = await builtSite();
  assert.match(JSON.parse(page("site.json")).release, /^[A-Z2-7]{8}$/);
});
