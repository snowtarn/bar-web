import assert from "node:assert/strict";
import { test } from "node:test";
import {
  archManifest,
  byMount,
  cacheEntries,
  manifestAddress,
  resolvedManifest,
} from "./mounts.mjs";

const mounts = {
  "/engine": [{ path: "base/a.sdz", url: "/build/base/a.sdz" }],
  "/demo": [{ path: "r 1.sdfz", url: "/demo/r 1.sdfz" }],
};
const SITE = "http://site.example/manifest.json";
const PAGE = "http://site.example/viewer/";
const RULE = { here: PAGE, origins: ["http://site.example"] };

test("cache paths are prefixed with their mount", () => {
  assert.deepEqual(
    cacheEntries(resolvedManifest({ mounts }, SITE, RULE).mounts).map((e) => [
      e.mount,
      e.path,
      e.url,
    ]),
    [
      ["/engine", "engine/base/a.sdz", "http://site.example/build/base/a.sdz"],
      ["/demo", "demo/r 1.sdfz", "http://site.example/demo/r%201.sdfz"],
    ],
  );
});

test("files go back to their mount under their path inside it", () => {
  assert.deepEqual(byMount(cacheEntries(mounts), ["A", "R"]), {
    "/engine": [{ name: "base/a.sdz", data: "A" }],
    "/demo": [{ name: "r 1.sdfz", data: "R" }],
  });
});

test("a manifest's paths are relative to it; whole addresses stay as they are", () => {
  const stored = "https://data.example/engine/v-i1-abc/manifest.json";
  assert.equal(
    manifestAddress("cont/a b#.lua.br", stored),
    "https://data.example/engine/v-i1-abc/cont/a%20b%23.lua.br",
  );
  assert.equal(manifestAddress("https://data.example/x.br", SITE), "https://data.example/x.br");
});

test("a stored package's manifest resolves to the data host, a site's own copy of the script to the site", () => {
  const manifest = resolvedManifest(
    {
      engine: "spring-headless.js",
      wasm: "https://data.example/e/w.wasm.br",
      widget: "w.lua.br",
      mounts: {},
    },
    "https://site.example/engine/v/manifest.json",
    {
      here: "https://site.example/viewer/",
      origins: ["https://site.example", "https://data.example"],
    },
  );
  assert.equal(manifest.engine, "https://site.example/engine/v/spring-headless.js");
  assert.equal(manifest.wasm, "https://data.example/e/w.wasm.br");
  assert.equal(manifest.widget, "https://site.example/engine/v/w.lua.br");
  assert.equal("expected" in manifest, false);
});

const STORED = "https://site.example/engine/v/manifest.json";
const ALLOWED = {
  here: "https://site.example/viewer/",
  origins: ["https://site.example", "https://data.example"],
};

test("an engine manifest cannot name a script on another origin, not even the data host's", () => {
  for (const engine of [
    "https://evil.example/x.mjs",
    "https://data.example/x.js",
    "data:text/javascript,1",
  ])
    assert.throws(() => resolvedManifest({ engine }, STORED, ALLOWED), /engine refused/);
});

test("the engine's script must be a script", () => {
  assert.throws(() => resolvedManifest({ engine: "x.wasm" }, STORED, ALLOWED), /engine refused/);
});

test("a manifest's data files only from allowed origins", () => {
  assert.throws(
    () => resolvedManifest({ wasm: "https://evil.example/w.wasm" }, STORED, ALLOWED),
    /wasm refused/,
  );
  const mounts = { "/engine": [{ path: "a", url: "//evil.example/a" }] };
  assert.throws(() => resolvedManifest({ mounts }, STORED, ALLOWED), /a file of \/engine refused/);
});

const WITH_WASM32 = {
  engine: "spring-headless.js",
  wasm: "https://data.example/e/w.wasm.br",
  wasm32: { engine: "wasm32/spring-headless.js", wasm: "https://data.example/e/wasm32/w.wasm.br" },
  widget: "w.lua.br",
  mounts: {},
};
const SITE_RULE = {
  here: "https://site.example/viewer/",
  origins: ["https://site.example", "https://data.example"],
};
const resolved = () =>
  resolvedManifest(WITH_WASM32, "https://site.example/engine/v/manifest.json", SITE_RULE);

test("the 32-bit build's script and wasm are resolved as the engine's are", () => {
  assert.deepEqual(resolved().wasm32, {
    engine: "https://site.example/engine/v/wasm32/spring-headless.js",
    wasm: "https://data.example/e/wasm32/w.wasm.br",
  });
});

test("the 32-bit build's script must be on the page's own origin too", () => {
  const elsewhere = { ...WITH_WASM32, wasm32: { engine: "https://data.example/e/wasm32/s.js" } };
  assert.throws(() =>
    resolvedManifest(elsewhere, "https://site.example/engine/v/manifest.json", SITE_RULE),
  );
});

test("a build's manifest has its script and wasm, and names the build", () => {
  const wasm32 = archManifest(resolved(), "wasm32");
  assert.equal(wasm32.engine, "https://site.example/engine/v/wasm32/spring-headless.js");
  assert.equal(wasm32.wasm, "https://data.example/e/wasm32/w.wasm.br");
  assert.equal(wasm32.arch, "wasm32");
  assert.equal("wasm32" in wasm32, false);
  const wasm64 = archManifest(resolved(), "wasm64");
  assert.equal(wasm64.engine, "https://site.example/engine/v/spring-headless.js");
  assert.equal(wasm64.arch, "wasm64");
});

test("a manifest without a 32-bit build refuses wasm32", () => {
  const { wasm32: _wasm32, ...only64 } = WITH_WASM32;
  assert.throws(() => archManifest(only64, "wasm32"), /no 32-bit/);
  assert.throws(() => archManifest(WITH_WASM32, "wasm16"), /not an engine build/);
});
