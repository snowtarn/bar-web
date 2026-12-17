import assert from "node:assert/strict";
import { test } from "node:test";
import type { SamplingNode } from "./sampling-tables.ts";
import { ownerOf, samplingTables, scale, tallyTables } from "./sampling-tables.ts";

const frame = (functionName: string, url: string, lineNumber = 0) => ({
  functionName,
  url,
  lineNumber,
  columnNumber: 0,
});
const node = (
  id: number,
  f: ReturnType<typeof frame>,
  selfSize: number,
  children: SamplingNode[] = [],
) => ({
  callFrame: f,
  selfSize,
  id,
  children,
});

const WRITER = "http://localhost:1/renderer/ts/stream/dist/block/block-writer.js";
const BUILDER = "http://localhost:1/renderer/ts/scene/dist/frame/frame-builder.js";

test("files are named by the part of the system they belong to", () => {
  assert.equal(ownerOf(WRITER), "player: block-writer");
  assert.equal(ownerOf(BUILDER), "renderer: frame-builder");
  assert.equal(
    ownerOf("http://localhost:1/renderer/ts/webgl2/dist/backend/backend.js"),
    "renderer (webgl2): backend",
  );
  assert.equal(ownerOf("http://localhost:1/pages/player/watch/watch.mjs"), "page: watch");
  assert.equal(ownerOf("http://localhost:1/pages/player/viewer/hud.mjs"), "page (viewer): hud");
  assert.equal(ownerOf(""), "(browser)");
});

test("a big allocation stands for itself, a small one for many", () => {
  assert.ok(Math.abs(scale(1e6) - 1) < 1e-9);
  assert.ok(scale(8) > 100);
});

test("an allocation is charged to the deepest of our files on its stack", () => {
  const leaf = node(3, frame("(anonymous)", ""), 100); // a browser callback below our code
  const writer = node(2, frame("publish", WRITER, 9), 50, [leaf]);
  const root = node(1, frame("(root)", ""), 0, [writer, node(4, frame("(program)", ""), 10)]);
  const t = samplingTables({ head: root, samples: [{ size: 1e6, nodeId: 3, ordinal: 1 }] });
  assert.deepEqual(
    t.owners.map((o) => [o.key, o.bytes]),
    [
      ["player: block-writer", 150],
      ["(browser)", 10],
    ],
  );
  assert.equal(t.totalBytes, 160);
  assert.equal(Math.round(t.owners[0]?.objects ?? 0), 1);
  assert.ok(t.sites.some((r) => /publish .*block-writer\.js:10$/.test(r.key)));
});

test("a buffer tally is charged to the first of our files in its stack", () => {
  const rows = [
    {
      kind: "Float32Array",
      site: `Array.map (native) < make (${BUILDER}:1:2) < draw`,
      objects: 3,
      bytes: 96,
    },
  ];
  const t = tallyTables(rows);
  assert.equal(t.owners[0]?.key, "renderer: frame-builder");
  assert.equal(t.totalObjects, 3);
});
