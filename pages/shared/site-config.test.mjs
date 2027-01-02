import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkedAddress,
  checkedSiteConfig,
  INLINE_CONFIG_ID,
  namedOrigins,
  readSite,
  SITE_CONFIG_VERSION,
  siteConfigProblem,
  siteConfigText,
} from "./site-config.mjs";

const HERE = "https://bar.example/landing/";
const ENGINE_VERSION = {
  version: "2026.09.03",
  build: "https://data.example/engine/e1/",
  manifest: "/engine/e1/manifest.json",
};
const ENGINE = { versions: [ENGINE_VERSION], index: "https://data.example/replays/engine.json" };
// The engine with one version, `fields` changed in it.
const withVersion = (fields) => ({ ...ENGINE, versions: [{ ...ENGINE_VERSION, ...fields }] });
const FULL = {
  data: "https://data.example/",
  home: "/replays",
  pages: { watch: "/replays/watch", engine: "/replays/engine" },
  engine: ENGINE,
  feedback: "/feedback",
  usage: { events: "https://api.example/events", webAnalytics: "0123456789abcdef0123456789abcdef" },
  release: "ABCDEFGH",
};

const problem = (fields) => siteConfigProblem({ version: SITE_CONFIG_VERSION, ...fields });
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });

test("a whole configuration is taken, with its version", () => {
  assert.equal(problem(FULL), null);
  assert.equal(problem({}), null);
  assert.deepEqual(checkedSiteConfig({ home: "/" }), { version: SITE_CONFIG_VERSION, home: "/" });
  assert.equal(siteConfigText({ home: "/" }), `{"version":${SITE_CONFIG_VERSION},"home":"/"}\n`);
});

test("local http addresses are taken for checks", () => {
  assert.equal(problem({ data: "http://127.0.0.1:8150/", usage: { events: "/events" } }), null);
  assert.equal(problem({ data: "http://localhost:8150/" }), null);
});

test("the engine may name a second build, the one with BARb, with its manifest", () => {
  const barb = { build: "https://data.example/engine/e2/", manifest: "/engine/e2/manifest.json" };
  assert.equal(problem({ engine: withVersion({ barb }) }), null);
  assert.equal(
    problem({ engine: withVersion({ barb: { build: barb.build } }) }),
    "engine.versions.0.barb.manifest: missing",
  );
  assert.equal(
    problem({ engine: withVersion({ barb: { ...barb, build: "https://data.example/e2" } }) }),
    "engine.versions.0.barb.build: not a folder",
  );
});

test("the engine may name its light engine, with its manifest", () => {
  const light = { build: "https://d.example/engine/l/", manifest: "/engine/l/manifest.json" };
  const engine = withVersion({ light });
  assert.equal(problem({ engine }), null);
  assert.ok(namedOrigins({ engine }).includes("https://d.example"));
});

test("the engines are one per version, newest first, and at least one", () => {
  const second = { ...ENGINE_VERSION, version: "2026.11.10" };
  assert.equal(problem({ engine: { ...ENGINE, versions: [second, ENGINE_VERSION] } }), null);
  assert.equal(
    problem({ engine: { ...ENGINE, versions: [ENGINE_VERSION, second] } }),
    "engine.versions.1: not newest first, or a version twice",
  );
  assert.equal(problem({ engine: { ...ENGINE, versions: [] } }), "engine.versions: no engine");
  assert.equal(
    problem({ engine: withVersion({ version: "latest" }) }),
    "engine.versions.0.version: not an engine version",
  );
});

test("the engine's default is one of its versions", () => {
  const second = { ...ENGINE_VERSION, version: "2026.11.10" };
  const engine = { ...ENGINE, versions: [second, ENGINE_VERSION] };
  assert.equal(problem({ engine: { ...engine, default: "2026.09.03" } }), null);
  assert.equal(
    problem({ engine: { ...engine, default: "2026.10.01" } }),
    "engine.default: not one of the versions",
  );
  assert.equal(
    problem({ engine: { ...engine, default: "latest" } }),
    "engine.default: not an engine version",
  );
});

test("a missing or other version is refused", () => {
  assert.equal(siteConfigProblem({ home: "/" }), "version: missing");
  assert.equal(siteConfigProblem({ version: 1 }), "version: not this version");
  assert.equal(siteConfigProblem([]), "not an object");
  assert.equal(siteConfigProblem(null), "not an object");
});

test("unknown keys are refused, nested ones too", () => {
  assert.equal(problem({ datas: "https://d.example/" }), "datas: not a field of site.json");
  assert.equal(
    problem({ engine: { ...ENGINE, extra: 1 } }),
    "engine.extra: not a field of site.json",
  );
  assert.throws(() => checkedSiteConfig({ datas: "x" }), /site.json: datas/);
  assert.equal(problem({ toString: "x" }), "toString: not a field of site.json");
});

test("each address keeps its rule", () => {
  const refused = [
    [{ data: "http://data.example/" }, "data: not https"],
    [{ data: "https://data.example" }, "data: not a folder"],
    [{ data: "javascript:alert(1)//" }, "data: not https"],
    [{ data: "https://u:p@data.example/" }, "data: a login or a fragment"],
    [{ home: "https://bar.example/" }, "home: not a path on the site"],
    [{ home: "//evil.example/" }, "home: not a path on the site"],
    [{ home: "/\\evil.example/" }, "home: not a path on the site"],
    [{ pages: { watch: "https://evil.example/watch" } }, "pages.watch: not a path on the site"],
    [{ pages: { engine: "//evil.example/" } }, "pages.engine: not a path on the site"],
    [{ pages: { landing: "/replays" } }, "pages.landing: not a field of site.json"],
    [
      { engine: withVersion({ build: "https://data.example/e" }) },
      "engine.versions.0.build: not a folder",
    ],
    [
      { engine: withVersion({ manifest: undefined }) },
      "engine.versions.0.manifest: not a path on the site",
    ],
    [{ engine: { index: ENGINE.index } }, "engine.versions: missing"],
    [{ engine: "on" }, "engine: not an object"],
    [{ feedback: "http://127.0.0.1:8150/feedback" }, "feedback: not https"],
    [{ feedback: "https://api.example/f#x" }, "feedback: a login or a fragment"],
    [{ source: "http://repo.example/bar-web" }, "source: not https"],
    [{ source: "/source" }, "source: not an address"],
    [{ source: "https://repo.example/a#b" }, "source: a login or a fragment"],
    [{ usage: { events: "http://api.example/events" } }, "usage.events: not https"],
    [{ usage: { webAnalytics: "<script>" } }, "usage.webAnalytics: not a token"],
  ];
  for (const [fields, reason] of refused) assert.equal(problem(fields), reason, reason);
});

test("a page reads the configuration, and missing or refused means none", async () => {
  const config = { version: SITE_CONFIG_VERSION, data: "https://d.example/" };
  assert.deepEqual(await readSite(HERE, answer(200, config)), config);
  assert.deepEqual(await readSite(HERE, answer(404, {})), {});
  assert.deepEqual(await readSite(HERE, answer(200, { data: "https://d.example/" })), {});
  const offline = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await readSite(HERE, offline), {});
});

// A page whose data block holds `text` (null: a page without the block).
const pageWith = (text) => ({
  getElementById: (id) => (id === INLINE_CONFIG_ID && text !== null ? { textContent: text } : null),
});

test("a page that carries the configuration reads it without a request", async () => {
  const config = { version: SITE_CONFIG_VERSION, data: "https://d.example/" };
  const doc = pageWith(JSON.stringify(config));
  assert.deepEqual(
    await readSite("https://carried.example/replays", globalThis.fetch, doc),
    config,
  );
});

test("a carried configuration that is refused or unreadable means none", async () => {
  const refused = pageWith(JSON.stringify({ data: "https://d.example/" }));
  assert.deepEqual(await readSite("https://refused.example/", globalThis.fetch, refused), {});
  const broken = pageWith("{");
  assert.deepEqual(await readSite("https://broken.example/", globalThis.fetch, broken), {});
});

test("the origins it names for fetching are the data's and the engine's", () => {
  const site = {
    data: "https://data.example/",
    engine: withVersion({
      build: "https://b.example/",
      barb: { build: "https://c.example/", manifest: "/m.json" },
    }),
    finerModels: "https://m.example/finer-models/",
  };
  assert.deepEqual(namedOrigins(site), [
    "https://data.example",
    "https://b.example",
    "https://c.example",
    "https://m.example",
  ]);
  assert.deepEqual(
    namedOrigins({ data: "/", feedback: "https://api.example/f", source: "https://repo.example/" }),
    [],
  );
  assert.deepEqual(namedOrigins({ data: "javascript:alert(1)//" }), []);
  assert.deepEqual(namedOrigins(undefined), []);
});

test("one address can be checked by its field's rule before it is written", () => {
  assert.equal(checkedAddress("engine.build", ENGINE_VERSION.build), ENGINE_VERSION.build);
  assert.throws(
    () => checkedAddress("engine.build", "http://b.example/"),
    /engine.build: not https/,
  );
  assert.throws(() => checkedAddress("data", "https://d.example"), /data: not a folder/);
});

test("a release is eight base32 characters, as a content hash", () => {
  assert.equal(problem({ release: "Z2Z2Z2Z2" }), null);
  assert.equal(problem({ release: "abcdefgh" }), "release: not a release");
  assert.equal(problem({ release: 1 }), "release: not a release");
});

test("the other data sources are a list of https folders, and named for the pages to fetch from", () => {
  const fallbackData = ["https://more.example/", "https://last.example/data/"];
  assert.equal(problem({ ...FULL, fallbackData }), null);
  assert.equal(problem({ fallbackData: "https://more.example/" }), "fallbackData: not a list");
  assert.equal(problem({ fallbackData: ["https://more.example"] }), "fallbackData.0: not a folder");
  assert.deepEqual(namedOrigins({ data: FULL.data, fallbackData }), [
    "https://data.example",
    "https://more.example",
    "https://last.example",
  ]);
});

test("a build is named by its commit and the hash of its files", () => {
  assert.equal(problem({ build: "b268711b8be9-Y3Z654KP" }), null);
  assert.equal(problem({ build: "Y3Z654KP" }), "build: not a build");
  assert.equal(problem({ build: "b268711b8be9-y3z654kp" }), "build: not a build");
});

test("the contribute page's host is an origin, and both its addresses are needed", () => {
  const problem = (contribute) => siteConfigProblem({ version: 2, contribute });
  const api = "/api/contribute";
  assert.equal(problem({ api, upload: "https://upload.example" }), null);
  assert.match(problem({ api, upload: "https://upload.example/folder/" }), /not an origin/);
  assert.match(problem({ api }), /upload: missing/);
});
