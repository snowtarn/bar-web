import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedSiteConfig } from "../shared/site-config.mjs";
import { headersFile } from "./build-site.ts";
import { headersFor, parseHeaders } from "./site-headers.ts";
import { workerPolicy } from "./site-json.ts";
import { configOf, policyAt as policyOfPath, policyText } from "./site-policy.ts";

const CODE = "/code";
// A dev-like site: its engine on the data host, the beacon, events and feedback on the site,
// BAR online.
const DEV = checkedSiteConfig({
  data: "https://bar-dev-data.example/",
  home: "/replays",
  pages: { online: "/lobby" },
  engine: {
    versions: [
      {
        version: "2026.09.03",
        build: "https://bar-dev-data.example/engine/e1/",
        manifest: "/engine/e1/manifest.json",
      },
    ],
    index: "https://bar-dev-data.example/replays/engine.json",
  },
  feedback: "/feedback",
  usage: { events: "https://api.example/events", webAnalytics: "0".repeat(32) },
});
// A production-like site: recorded replays only, no beacon, no usage events.
const PROD = checkedSiteConfig({
  data: "https://bar-data.example/",
  home: "/replays",
  feedback: "/feedback",
});

// The policy the site's header file gives `path`, as directive -> sources.
function policyAt(site: typeof DEV, path: string): Record<string, string> {
  const value = headersFor(parseHeaders(headersFile([], site)), path)["content-security-policy"];
  assert.ok(value, `no policy at ${path}`);
  assert.ok(!value.includes(","), `two policies at ${path}: ${value}`);
  const entries = value.split("; ").map((d) => d.split(" ")) as [string, ...string[]][];
  return Object.fromEntries(entries.map(([name, ...sources]) => [name, sources.join(" ")]));
}

const BASE = {
  "default-src": "'none'",
  "base-uri": "'none'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
};

test("every response has the base policy: nothing but the site's own styles and images", () => {
  for (const path of ["/site.json", "/replays/other", `${CODE}/chunks/a.mjs`])
    assert.deepEqual(policyAt(PROD, path), { ...BASE, "style-src": "'self'", "img-src": "'self'" });
});

test("the landing page with the beacon: its two hosts, the data, the events", () => {
  const policy = policyAt(DEV, "/replays");
  assert.equal(policy["script-src"], "'self' https://static.cloudflareinsights.com");
  assert.equal(
    policy["connect-src"],
    "'self' https://bar-dev-data.example https://api.example https://cloudflareinsights.com",
  );
  assert.equal(policy["img-src"], "'self' https://bar-dev-data.example");
  assert.equal(policy["worker-src"], undefined);
  assert.deepEqual({ ...policy, ...BASE }, policy);
});

test("the watch page with the beacon: workers and the web manifest from the site", () => {
  const policy = policyAt(DEV, "/replays/watch");
  assert.equal(policy["script-src"], "'self' https://static.cloudflareinsights.com");
  assert.equal(policy["worker-src"], "'self'");
  assert.equal(policy["manifest-src"], "'self'");
  assert.equal(policy["img-src"], "'self'");
  assert.equal(policy["media-src"], "blob:");
  assert.deepEqual(policyAt(DEV, `${CODE}/player/watch/player-worker-ABCDEFGH.js`), policy);
});

test("the engine page, its workers and the engine compile wasm and have no beacon", () => {
  for (const path of [
    "/replays/engine",
    "/play",
    `${CODE}/player/skirmish/skirmish-page-A.mjs`,
    `${CODE}/player/viewer/viewer-A.mjs`,
    `${CODE}/player/replay/sim-worker-A.mjs`,
    "/engine/e1/x.js",
  ]) {
    const policy = policyAt(DEV, path);
    assert.equal(policy["script-src"], "'self' 'wasm-unsafe-eval'", path);
    assert.equal(policy["worker-src"], "'self'", path);
    assert.equal(
      policy["connect-src"],
      "'self' https://bar-dev-data.example https://api.example " +
        "wss://bar-relay.snowtarn.dev https://bar-live.snowtarn.dev " +
        "http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*",
      path,
    );
    assert.equal(policy["frame-ancestors"], "'self'", path);
    assert.equal(policy["media-src"], "blob:", path); // BAR's music
  }
});

test("Play and the rooms show the maps' thumbnails from the data host", () => {
  for (const path of ["/play", "/room/abc", "/lobby"])
    assert.equal(policyAt(DEV, path)["img-src"], "'self' https://bar-dev-data.example", path);
});

test("BAR online's page reaches the relay and its content, or the bridge or a relay on the user's machine", () => {
  const policy = policyAt(DEV, "/lobby");
  assert.equal(
    policy["connect-src"],
    "'self' https://bar-dev-data.example https://api.example " +
      "https://bar-relay.snowtarn.dev wss://bar-relay.snowtarn.dev https://bar-live.snowtarn.dev " +
      "http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*",
  );
  assert.equal(policy["script-src"], "'self'");
  assert.equal(policy["frame-src"], "'self'", "it frames the engine pages");
  assert.equal(policy["frame-ancestors"], "'none'");
  assert.equal(policy["media-src"], undefined, "it plays no music");
});

test("without BAR online no page is framed and no relay is named", () => {
  for (const path of ["/replays/engine", "/play", "/replays"]) {
    const policy = policyAt(PROD, path);
    assert.equal(policy["frame-ancestors"], "'none'", path);
    assert.equal(policy["frame-src"], undefined, path);
    assert.ok(!JSON.stringify(policy).includes("relay"), path);
  }
});

test("a production-like site names its data only: no beacon, no wasm, nothing wildcarded", () => {
  const all = ["/replays", "/replays/watch", "/replays/engine", "/play"].map((path) =>
    JSON.stringify(policyAt(PROD, path)),
  );
  for (const policy of all) {
    assert.ok(!policy.includes("cloudflareinsights"), policy);
    assert.ok(!policy.includes("wasm"), policy);
    assert.ok(!policy.includes("*"), policy);
    assert.ok(!policy.includes("unsafe-inline"), policy);
    assert.ok(policy.includes("'self' https://bar-data.example"), policy);
  }
});

test("any page may frame the embedded pages, and no other page of the site", () => {
  const ancestors = (path: string) => policyAt(DEV, path)["frame-ancestors"];
  for (const path of ["/embed/replay", "/embed/skirmish"]) assert.equal(ancestors(path), "*", path);
  for (const path of ["/replays", "/replays/watch", "/lobby", "/room", "/games", "/site.json"])
    assert.equal(ancestors(path), "'none'", path);
  for (const path of ["/replays/engine", "/play"]) assert.equal(ancestors(path), "'self'", path);
});

test("the embedded player reaches the game's files and nothing that tells anyone anything", () => {
  const policy = policyAt(DEV, "/embed/replay");
  assert.equal(policy["connect-src"], "'self' https://bar-dev-data.example");
  assert.equal(policy["script-src"], "'self'");
  assert.deepEqual(
    Object.keys(configOf("embed", DEV)).filter((key) => /feedback|usage|pages/.test(key)),
    [],
  );
});

test("the embedded skirmish runs the engine, and tells nobody anything either", () => {
  const policy = policyAt(DEV, "/embed/skirmish");
  assert.equal(policy["connect-src"], "'self' https://bar-dev-data.example");
  assert.match(policy["script-src"] ?? "", /'wasm-unsafe-eval'/);
  assert.deepEqual(
    Object.keys(configOf("embedSkirmish", DEV)).filter((key) => /feedback|usage|pages/.test(key)),
    [],
  );
});

test("the embedded skirmish alone is isolated in a frame of another website", () => {
  const rules = parseHeaders(headersFile([], DEV));
  const headers = headersFor(rules, "/embed/skirmish");
  assert.equal(headers["document-isolation-policy"], "isolate-and-require-corp");
  assert.equal(headers["cross-origin-embedder-policy"], "require-corp");
  assert.equal(headers["cross-origin-resource-policy"], "cross-origin");
  assert.equal(headersFor(rules, "/play")["document-isolation-policy"], undefined);
});

test("a site not built to be indexed keeps every kind of file out of search engines", () => {
  const rules = parseHeaders(headersFile(["code/a-ABCDEFGH.mjs"], PROD));
  for (const path of [
    "/replays",
    "/replays/watch",
    "/replays/engine",
    "/site.json",
    "/code/a-ABCDEFGH.mjs",
  ])
    assert.equal(headersFor(rules, path)["x-robots-tag"], "noindex, nofollow", path);
});

test("the hardening headers are on every response", () => {
  const headers = headersFor(parseHeaders(headersFile([], PROD)), "/replays/watch");
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.match(headers["permissions-policy"] ?? "", /^accelerometer=\(\), .*camera=\(\)/);
  assert.ok(!/fullscreen|clipboard|autoplay/.test(headers["permissions-policy"] ?? ""));
});

test("a replay's address has its page's policy", () => {
  const id = "cbb8086b6cc2a20ac6cf46905768f95d";
  assert.deepEqual(policyAt(PROD, `/replays/watch/${id}`), policyAt(PROD, "/replays/watch"));
  assert.deepEqual(policyAt(PROD, `/replays/engine/${id}`), policyAt(PROD, "/replays/engine"));
});

test("the policy at a path is the one the header file gives it", () => {
  const paths = ["/replays/engine", `${CODE}/player/replay/w-ABCDEFGH.mjs`, `${CODE}/chunks/a.mjs`];
  for (const site of [DEV, PROD])
    for (const path of [
      ...paths,
      "/lobby",
      "/room",
      "/room/abcdefghijklmnopqrst",
      "/games",
      `${CODE}/player/spectate/s.mjs`,
      "/replays",
    ]) {
      const header = headersFor(parseHeaders(headersFile([], site)), path);
      assert.equal(policyText(policyOfPath(path, site)), header["content-security-policy"], path);
    }
});

test("a worker's policy is its built path's: the engine's workers have the engine page's", () => {
  const policy = workerPolicy(JSON.stringify(DEV));
  assert.equal(
    policy("pages/player/replay/fallback-worker.mjs"),
    policyText(policyOfPath("/replays/engine", DEV)),
  );
  assert.match(policy("pages/player/replay/fallback-worker.mjs"), /https:\/\/bar-live/);
});

test("the open games page has the lobby's policy, whose folder its code shares", () => {
  assert.deepEqual(policyAt(DEV, "/games"), policyAt(DEV, "/lobby"));
});

test("the contribute page runs the engine and sends to the recordings' host, which no other page reaches", () => {
  const upload = "https://upload.example";
  const site = checkedSiteConfig({ ...DEV, contribute: { api: "/api/contribute", upload } });
  const policy = policyAt(site, "/contribute");
  assert.match(policy["script-src"] as string, /'wasm-unsafe-eval'/);
  assert.equal(policy["worker-src"], "'self'");
  assert.ok(policy["connect-src"]?.endsWith(` ${upload}`));
  for (const path of ["/replays", "/replays/watch", "/replays/engine", "/play", "/lobby"])
    assert.ok(!policyAt(site, path)["connect-src"]?.includes(upload), path);
});

test("the contribute page is cross-origin isolated, as the engine needs", () => {
  const contribute = { api: "/api/contribute", upload: "https://upload.example" };
  const headers = headersFile([], checkedSiteConfig({ ...DEV, contribute }));
  const page = headersFor(parseHeaders(headers), "/contribute");
  assert.equal(page["cross-origin-embedder-policy"], "require-corp");
  assert.equal(page["cross-origin-opener-policy"], "same-origin");
});
