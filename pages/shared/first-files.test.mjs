import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkAt, firstFiles } from "./first-files.mjs";

// A made-up manifest: three chunks of 240 frames, the first with a terrain file.
const MANIFEST = {
  frames: { first: 0, perSecond: 30 },
  header: { file: "header.bin.br", sha256: "h", bytes: 10 },
  chunks: [0, 240, 480].map((firstFrame, i) => ({
    file: `chunks/00000${i}.bin.br`,
    sha256: `c${i}`,
    bytes: 100,
    firstFrame,
    ...(i === 0 && {
      tracks: { terrain: { file: "chunks/000000.terrain.bin.br", sha256: "t0", bytes: 1 } },
    }),
  })),
};
const REC = "http://site/recordings/a/e/k/";

test("the chunk holding a frame", () => {
  assert.equal(chunkAt(MANIFEST, 0).sha256, "c0");
  assert.equal(chunkAt(MANIFEST, 479).sha256, "c1");
  assert.equal(chunkAt(MANIFEST, 9999).sha256, "c2");
});

test("the first picture's files: header, coarse heights, chunk, its terrain and the assets list", () => {
  const manifest = {
    ...MANIFEST,
    heights: { coarse: { file: "../../../../content/c.br", sha256: "hc", bytes: 5 } },
    assets: { file: "assets.json", sha256: "a", bytes: 7 },
  };
  assert.deepEqual(firstFiles(manifest, REC), [
    { url: `${REC}header.bin.br?sha256=h`, bytes: 10 },
    { url: "http://site/content/c.br?sha256=hc", bytes: 5 },
    { url: `${REC}chunks/000000.bin.br?sha256=c0`, bytes: 100 },
    { url: `${REC}chunks/000000.terrain.bin.br?sha256=t0`, bytes: 1 },
    { url: `${REC}assets.json`, bytes: 7 },
  ]);
});

test("a later frame's chunk, and nothing a recording does not name", () => {
  assert.deepEqual(
    firstFiles(MANIFEST, REC, 300).map((f) => f.url),
    [`${REC}header.bin.br?sha256=h`, `${REC}chunks/000001.bin.br?sha256=c1`],
  );
});

test("a format 7 recording: the start, the chunk and the world file it names", () => {
  const recording = {
    frames: { first: 0, perSecond: 30 },
    start: { file: "start.bin.br", sha256: "s", bytes: 10 },
    worlds: [0, 1].map((i) => ({ file: `worlds/000${i}.bin.br`, sha256: `w${i}`, bytes: 5 })),
    chunks: MANIFEST.chunks.map(({ tracks, ...chunk }, i) => ({ ...chunk, world: i >> 1 })),
  };
  assert.deepEqual(firstFiles(recording, REC, 730), [
    { url: `${REC}start.bin.br?sha256=s`, bytes: 10 },
    { url: `${REC}worlds/0001.bin.br?sha256=w1`, bytes: 5 },
    { url: `${REC}chunks/000002.bin.br?sha256=c2`, bytes: 100 },
  ]);
});
