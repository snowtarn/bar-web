import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReplayIdentity } from "../encode/write.ts";
import { currentKey } from "./key.ts";
import { buildManifest, tierBytes } from "./publish-manifest.ts";
import type { ReplaySummary } from "./summary.ts";

const file = (path: string, bytes: number) => ({ path, bytes, sha256: "00" });
const identity: ReplayIdentity = {
  id: "ab",
  fileName: "a.sdfz",
  sha256: "11",
  engineVersion: "e",
  gameVersion: "g",
  map: "m",
};
const summary = { map: "m" } as ReplaySummary;

test("a tier's bytes are split into stream, tracks and the rest", () => {
  const files = [
    file("header.bin.br", 10),
    file("chunks/000000.bin.br", 100),
    file("chunks/000000.view.bin.br", 7),
    file("chunks/000000.details.bin.br", 5),
    file("chunks/000000.sound.bin.br", 2),
    file("stats.json", 3),
    file("thumbnail.png", 9),
    file("thin/chunks/000000.bin.br", 50),
  ];
  const tiers = ["full", "thin"];
  assert.deepEqual(tierBytes(files, "full", tiers), { stream: 110, tracks: 14, other: 3 });
  assert.deepEqual(tierBytes(files, "thin", tiers), { stream: 50, tracks: 0, other: 0 });
});

test("a format 7 recording's start, world files and chunks are its stream", () => {
  const files = [
    file("start.bin.br", 10),
    file("worlds/0000.bin.br", 40),
    file("chunks/000000.bin.br", 60),
    file("cursors/000.bin.br", 4),
    file("manifest.json", 3),
  ];
  assert.deepEqual(tierBytes(files, "full", ["full"]), { stream: 110, tracks: 0, other: 7 });
});

test("the manifest lists files in path order and totals them", () => {
  const manifest = buildManifest({
    key: currentKey(identity),
    replay: { id: "ab", fileName: "a.sdfz", sha256: "11", map: "m" },
    summary,
    files: [file("thumbnail.png", 4), file("manifest.json", 2), file("thin/manifest.json", 2)],
    content: [{ ...file("pool/ab/x.gz", 9), group: "models" }],
  });
  assert.deepEqual(
    manifest.files.map((f) => f.path),
    ["manifest.json", "thin/manifest.json", "thumbnail.png"],
  );
  assert.equal(manifest.totals.bytes, 8);
  assert.equal(manifest.totals.thumbnail, 4);
  assert.deepEqual(manifest.totals.content, { files: 1, bytes: 9 });
});
