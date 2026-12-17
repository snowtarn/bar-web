import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedSiteConfig } from "../shared/site-config.mjs";
import { headersFile } from "./build-site.ts";
import { headersFor, parseHeaders } from "./site-headers.ts";

const FILE = `/*
  Cache-Control: no-cache
  X-Content-Type-Options: nosniff
/pages/chunks/*
  ! Cache-Control
  Cache-Control: immutable
/pages/player/viewer/*
  Cross-Origin-Embedder-Policy: require-corp
/pages/player/viewer/*
  X-Extra: a
/*
  X-Extra: b
`;

const rules = parseHeaders(FILE);

test("every matching rule applies, in order", () => {
  assert.deepEqual(headersFor(rules, "/pages/player/watch/index.html"), {
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "x-extra": "b",
  });
  assert.equal(headersFor(rules, "/pages/player/viewer/x.mjs")["x-extra"], "a, b");
});

test("a removal takes back what an earlier rule set", () => {
  assert.equal(headersFor(rules, "/pages/chunks/a-1.js")["cache-control"], "immutable");
});

test("a splat matches nothing too: a folder's own address", () => {
  assert.equal(
    headersFor(rules, "/pages/player/viewer/")["cross-origin-embedder-policy"],
    "require-corp",
  );
  assert.equal(headersFor(rules, "/pages/viewerx")["cross-origin-embedder-policy"], undefined);
});

test("the built site's own header file isolates the engine page and nothing else", () => {
  const site = parseHeaders(headersFile([], checkedSiteConfig({})));
  const isolated = (path: string) =>
    headersFor(site, path)["cross-origin-embedder-policy"] === "require-corp";
  assert.ok(isolated("/replays/engine"));
  assert.ok(isolated("/play"));
  assert.ok(isolated("/code/player/skirmish/skirmish-page-ABCDEFGH.mjs"));
  assert.ok(isolated("/code/player/viewer/viewer-page-ABCDEFGH.mjs"));
  assert.ok(isolated("/code/player/replay/sim-worker-ABCDEFGH.mjs"));
  assert.ok(isolated("/engine/2026.09.03-i12-0123456789ab/spring-headless.js"));
  assert.ok(!isolated("/replays/watch"));
  assert.ok(!isolated("/replays"));
  assert.ok(!isolated("/code/player/watch/player-worker-ABCDEFGH.js"));
});

test("a header line before any path is refused", () => {
  assert.throws(() => parseHeaders("  X: y\n"), /before any path/);
});
