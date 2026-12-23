import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkAt, firstFiles } from "./first-files.mjs";

// A made-up manifest: three chunks of 240 frames, the first two with one world file.
const MANIFEST = {
  frames: { first: 0, perSecond: 30 },
  start: { file: "start.bin.br", sha256: "s", bytes: 10 },
  heights: { coarse: { file: "../../../../content/c.br", sha256: "hc", bytes: 5 } },
  assets: { file: "assets.json", sha256: "a", bytes: 7 },
  worlds: [0, 1].map((i) => ({ file: `worlds/000${i}.bin.br`, sha256: `w${i}`, bytes: 1 })),
  chunks: [0, 240, 480].map((firstFrame, i) => ({
    file: `chunks/00000${i}.bin.br`,
    sha256: `c${i}`,
    bytes: 100,
    firstFrame,
    world: i >> 1,
  })),
};
const REC = "http://site/recordings/a/e/k/";

test("the chunk holding a frame", () => {
  assert.equal(chunkAt(MANIFEST, 0).sha256, "c0");
  assert.equal(chunkAt(MANIFEST, 479).sha256, "c1");
  assert.equal(chunkAt(MANIFEST, 9999).sha256, "c2");
});

test("the first picture's files: start, coarse heights, world file, chunk and the assets list", () => {
  assert.deepEqual(firstFiles(MANIFEST, REC), [
    { url: `${REC}start.bin.br?sha256=s`, bytes: 10 },
    { url: "http://site/content/c.br?sha256=hc", bytes: 5 },
    { url: `${REC}worlds/0000.bin.br?sha256=w0`, bytes: 1 },
    { url: `${REC}chunks/000000.bin.br?sha256=c0`, bytes: 100 },
    { url: `${REC}assets.json`, bytes: 7 },
  ]);
});

test("a later frame's chunk with its world file, and no assets list where there is none", () => {
  const { assets, ...bare } = MANIFEST;
  assert.deepEqual(
    firstFiles(bare, REC, 730).map((f) => f.url.slice(REC.length)),
    [
      "start.bin.br?sha256=s",
      new URL("../../../../content/c.br?sha256=hc", REC).href.slice(REC.length),
      "worlds/0001.bin.br?sha256=w1",
      "chunks/000002.bin.br?sha256=c2",
    ],
  );
});
