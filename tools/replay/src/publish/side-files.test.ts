import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { writerSources, writersFingerprint } from "./side-file-writers.ts";
import { SIDE_FILES_VERSION } from "./side-files.ts";
import { relativeModules } from "./source-fingerprint.ts";

const REPO = join(import.meta.dirname, "../../../..");

// The writers' fingerprint as of the side files' version. When a writer changes: if a side
// file's content changes, raise SIDE_FILES_VERSION (side-files.ts); either way, record both.
const RECORDED = {
  version: 5,
  fingerprint: "a873f960fc76e20cc9c527dcc369f93fbaa56d170bf5f997d409ea289a4fc744",
};

test("a change to a side file's writer comes with a decision about the side files' version", () => {
  const now = writersFingerprint(REPO);
  const advice =
    "a side file's writer changed: raise SIDE_FILES_VERSION in side-files.ts if its output " +
    `changes, and record version ${SIDE_FILES_VERSION} with fingerprint ${now} in side-files.test.ts`;
  assert.equal(now, RECORDED.fingerprint, advice);
  assert.equal(SIDE_FILES_VERSION, RECORDED.version, advice);
});

test("the writers' sources take in each side file's maker", () => {
  const sources = writerSources(REPO);
  for (const file of [
    "tools/replay/src/stats/gather.ts",
    "pages/player/data/replay-messages.mjs",
    "tools/replay/src/publish/thumbnail.ts",
    "tools/replay/src/publish/cursors.ts",
    "tools/replay/src/textures/encode-worker.ts",
    "tools/replay/src/encode/asset-set.ts",
    "tools/replay/src/pipeline/publish.ts",
  ])
    assert.ok(sources.includes(file), file);
});

test("the writers' sources leave out tests and what other versions cover", () => {
  const sources = writerSources(REPO);
  assert.ok(!sources.some((f) => f.endsWith(".test.ts")));
  assert.ok(!sources.some((f) => f.startsWith("renderer/ts/stream/")));
  assert.ok(!sources.some((f) => f.startsWith("renderer/ts/scene/")));
});

test("imports, re-exports, dynamic imports and worker files are followed", () => {
  const source = [
    'import { a } from "./a.ts";',
    'export { b } from "../b.ts";',
    'const c = await import("./c.mjs");',
    'new Worker(new URL("./d.ts", import.meta.url));',
    'import { e } from "node:fs";',
  ].join("\n");
  assert.deepEqual(relativeModules(source), ["./a.ts", "../b.ts", "./c.mjs", "./d.ts"]);
});
