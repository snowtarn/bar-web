import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { configureSite, type SiteOptions, siteFiles, storedAt } from "./build-site.ts";
import type { EngineManifest } from "./engine-package.ts";
import type { FetchedEngine } from "./engine-site.ts";
import { buildId, defaultEngineOf, engineVersionsOf, makeBuild, readBuild } from "./site-build.ts";
import { isHashed } from "./site-hash.ts";

const REPO = resolve(import.meta.dirname, "../..");
const DEV: SiteOptions = {
  data: ["https://dev-data.example/", "https://data.example/"],
  usage: { views: "/views" },
  online: true,
};
const PROD: SiteOptions = {
  data: ["https://data.example/"],
  usage: { views: "/views" },
  indexable: "https://site.example",
  online: true,
};

// One build of the repository's pages, configured as dev and as prod, for the tests below.
let made: Promise<{ dir: string; dev: string; prod: string }> | undefined;
function configured() {
  made ??= (async () => {
    const root = mkdtempSync(join(tmpdir(), "site-build-"));
    const dir = join(root, "build");
    await makeBuild(REPO, dir, {}, "0123456789ab");
    await configureSite(dir, DEV, join(root, "dev"));
    await configureSite(dir, PROD, join(root, "prod"));
    return { dir, dev: join(root, "dev"), prod: join(root, "prod") };
  })();
  return made;
}

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const siteJson = (root: string) => JSON.parse(read(root, "site.json"));

test("a build is named by its commit and its files, and holds every page unconfigured", async () => {
  const { dir } = await configured();
  const build = readBuild(dir);
  assert.match(build.id, /^0123456789ab-[A-Z2-7]{8}$/);
  assert.equal(build.source, "0123456789ab");
  assert.deepEqual(Object.keys(build.pages).sort(), [
    "contribute",
    "embed",
    "embedSkirmish",
    "engine",
    "games",
    "landing",
    "missing",
    "online",
    "room",
    "skirmish",
    "watch",
  ]);
  assert.ok(!read(join(dir, "site"), "replays.html").includes('id="site-config"'));
  assert.ok(!existsSync(join(dir, "site", "site.json")));
});

test("the id changes with any file and with the engines", () => {
  const files = new Map([["a.mjs", new Uint8Array([1])]]);
  const id = buildId("c", files, {});
  assert.notEqual(buildId("c", new Map([["a.mjs", new Uint8Array([2])]]), {}), id);
  assert.notEqual(buildId("c", files, { build: "e" }), id);
  assert.equal(buildId("c", files, {}), id);
});

// A fetched engine package of `version`, named `id`.
const fetched = (version: string, id = version): FetchedEngine => ({
  manifest: { id, engineVersion: version } as EngineManifest,
  script: new Uint8Array(),
});

test("the engines are by version, newest first, each with the BARb engine of its version", () => {
  const versions = engineVersionsOf(
    [fetched("2026.09.03"), fetched("2026.11.10")],
    [fetched("2026.09.03", "barb")],
  );
  assert.deepEqual(
    versions.map(({ version, barb }) => [version, barb?.manifest.id ?? null]),
    [
      ["2026.11.10", null],
      ["2026.09.03", "barb"],
    ],
  );
});

test("a version's light engine stands beside its engine", () => {
  const versions = engineVersionsOf([fetched("2026.09.03")], [], [fetched("2026.09.03", "light")]);
  assert.equal(versions[0]?.engine.manifest.id, "2026.09.03");
  assert.equal(versions[0]?.light?.manifest.id, "light");
});

// A repository whose engine/default-version.txt names `version`.
function repoWithDefault(version: string): string {
  const repo = mkdtempSync(join(tmpdir(), "default-engine-"));
  mkdirSync(join(repo, "engine"));
  writeFileSync(join(repo, "engine", "default-version.txt"), `${version}\n`);
  return repo;
}

test("the build's default engine is the repository's, when the build has its engine", () => {
  const engines = engineVersionsOf([fetched("2026.09.03"), fetched("2026.11.10")], []).map(
    ({ version }) => ({ version }),
  ) as Parameters<typeof defaultEngineOf>[1];
  assert.equal(defaultEngineOf(repoWithDefault("2026.09.03"), engines), "2026.09.03");
  assert.equal(defaultEngineOf(repoWithDefault("2026.10.01"), engines), undefined);
});

test("a version's engine with the recorder stands beside its engine", () => {
  const recorder = fetched("2026.09.03", "recorder");
  const versions = engineVersionsOf([fetched("2026.09.03")], [], [], [recorder]);
  assert.equal(versions[0]?.recorder?.manifest.id, "recorder");
});

test("two engines of one version, or a BARb or light engine without its version's, are refused", () => {
  assert.throws(
    () => engineVersionsOf([fetched("2026.09.03"), fetched("2026.09.03", "b")], []),
    /two engines/,
  );
  assert.throws(
    () => engineVersionsOf([fetched("2026.09.03")], [fetched("2026.11.10")]),
    /its version/,
  );
  assert.throws(
    () => engineVersionsOf([fetched("2026.09.03")], [], [fetched("2026.11.10")]),
    /its version/,
  );
});

test("both sites serve the build's code byte for byte, and name the build", async () => {
  const { dir, dev, prod } = await configured();
  const hashed = siteFiles(dev).filter(isHashed);
  assert.ok(hashed.length > 10);
  assert.deepEqual(siteFiles(prod).filter(isHashed), hashed);
  for (const path of hashed) assert.equal(read(dev, path), read(prod, path), path);
  const { id } = readBuild(dir);
  assert.equal(siteJson(dev).build, id);
  assert.equal(siteJson(prod).build, id);
});

test("each site names its data sources in order: the first as data, the rest after it", async () => {
  const { dev, prod } = await configured();
  assert.equal(siteJson(dev).data, "https://dev-data.example/");
  assert.deepEqual(siteJson(dev).fallbackData, ["https://data.example/"]);
  assert.equal(siteJson(prod).data, "https://data.example/");
  assert.equal(siteJson(prod).fallbackData, undefined);
  assert.match(
    read(dev, "_headers"),
    /connect-src 'self' https:\/\/dev-data.example https:\/\/data.example/,
  );
});

test("only the indexable site is open to search engines", async () => {
  const { dev, prod } = await configured();
  assert.match(read(dev, "_headers"), /X-Robots-Tag: noindex/);
  assert.equal(read(dev, "robots.txt"), "User-agent: *\nDisallow: /\n");
  assert.ok(!existsSync(join(dev, "sitemap.xml")));
  assert.doesNotMatch(read(prod, "_headers"), /X-Robots-Tag/);
  assert.match(read(prod, "robots.txt"), /Sitemap: https:\/\/site.example\/sitemap.xml/);
  assert.match(
    read(prod, "replays.html"),
    /<link rel="canonical" href="https:\/\/site.example\/replays">/,
  );
  assert.doesNotMatch(read(dev, "replays.html"), /rel="canonical"/);
});

test("a site without BAR online has no online page, no room page and no open games", async () => {
  const { dir } = await configured();
  const out = join(mkdtempSync(join(tmpdir(), "site-build-")), "offline");
  await configureSite(dir, { ...PROD, online: false }, out);
  assert.ok(!existsSync(join(out, "lobby.html")));
  assert.ok(!existsSync(join(out, "room.html")));
  assert.ok(!existsSync(join(out, "games.html")));
  assert.doesNotMatch(readFileSync(join(out, "_redirects"), "utf8"), /room|online|lobby/);
  assert.equal(siteJson(out).pages.online, undefined);
});

test("a site without the contribute page has no such page and does not name it", async () => {
  const { dev } = await configured();
  assert.ok(!existsSync(join(dev, "contribute.html")));
  assert.equal(siteJson(dev).pages.contribute, undefined);
});

test("the contribute page needs an engine with the recorder", async () => {
  const { dir } = await configured();
  const out = join(mkdtempSync(join(tmpdir(), "site-build-")), "contribute");
  const contribute = { api: "/api/contribute", upload: "https://upload.example" };
  await assert.rejects(configureSite(dir, { ...DEV, contribute }, out), /--engine-recorder/);
  assert.ok(!existsSync(out));
});

test("a site is configured into a new folder only", async () => {
  const { dir, dev } = await configured();
  await assert.rejects(configureSite(dir, DEV, dev), /exists/);
});

// A fetch answering 200 for the addresses in `held`, else 404.
const holding = (held: string[]) =>
  (async (url: string | URL | Request) =>
    new Response("{}", { status: held.includes(String(url)) ? 200 : 404 })) as typeof fetch;

test("an engine is named where the first data source that has it stores it", async () => {
  const sources = ["https://dev-data.example/", "https://data.example/"];
  const manifest = (source: string) => `${source}engine/e1/manifest.json`;
  const both = holding(sources.map(manifest));
  assert.equal(await storedAt("e1", sources, both), "https://dev-data.example/engine/e1/");
  const second = holding([manifest("https://data.example/")]);
  assert.equal(await storedAt("e1", sources, second), "https://data.example/engine/e1/");
  await assert.rejects(storedAt("e1", sources, holding([])), /none of the data sources/);
});
