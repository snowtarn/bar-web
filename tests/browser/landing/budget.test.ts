import assert from "node:assert/strict";
import { test } from "node:test";
import type { Served } from "../src/storage-like.ts";
import { budgetTable, inFlight, kindOf, tally } from "./budget.ts";

const served = (path: string, bytes: number, start: number, end: number): Served => ({
  path,
  status: 200,
  bytes,
  start,
  end,
});

test("answers are sorted by what they are", () => {
  assert.equal(kindOf("/renderer/ts/webgpu/dist/index.js"), "renderer");
  assert.equal(kindOf("/recordings/a/e/k/header.bin.br?sha256=x"), "recording");
  assert.equal(kindOf("/recordings/a/e/k/stats.json"), "side");
  assert.equal(kindOf("/content/pool/aa/b.gz"), "assets");
  assert.equal(kindOf("/replays/index.json"), "index");
  assert.equal(kindOf("/replays/maps/glade.minimap.br"), "assets");
  assert.equal(kindOf("/code/player/watch/watch-ABCDEFGH.mjs"), "page");
  assert.equal(kindOf("/favicon.ico"), "other");
});

test("the tally counts only what was sent by then", () => {
  const log = [
    served("/replays/watch", 100, 0, 10),
    served("/renderer/ts/webgpu/dist/index.js", 1000, 10, 50),
    served("/content/pool/aa/b.gz", 5000, 60, 200),
  ];
  const t = tally(log, 100);
  assert.deepEqual(t.page, { requests: 1, bytes: 100 });
  assert.deepEqual(t.renderer, { requests: 1, bytes: 1000 });
  assert.deepEqual(t.assets, { requests: 0, bytes: 0 });
  assert.deepEqual(t.total, { requests: 2, bytes: 1100 });
  assert.deepEqual(tally(log).total, { requests: 3, bytes: 6100 });
});

test("answers in flight at a moment", () => {
  const log = [served("/a", 1, 0, 10), served("/b", 1, 5, 30)];
  assert.deepEqual(
    inFlight(log, 20).map((s) => s.path),
    ["/b"],
  );
});

test("the table shows time and what came before the first picture", () => {
  const toPicture = tally([
    served("/replays/watch", 1000, 0, 10),
    served("/recordings/a/e/k/header.bin.br", 4000, 10, 20),
  ]);
  const table = budgetTable([
    {
      recording: "1v1",
      speed: "5",
      via: "direct",
      firstPictureMs: 900,
      completeMs: null,
      toPicture,
    },
  ]);
  const row = table.split("\n")[2] ?? "";
  assert.match(
    row,
    /^\| 1v1 \| 5 Mbit\/s \| direct \| 900 ms \| - ms \| 5 \/ 2 \| 1 \/ 1 \| 4 \/ 1 \| 0 \/ 0 \| 0 \/ 0 \|$/,
  );
});
