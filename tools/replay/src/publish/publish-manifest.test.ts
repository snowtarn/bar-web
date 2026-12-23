import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReplayIdentity } from "../encode/identity.ts";
import { keyFor } from "./key.ts";
import { buildManifest, recordingBytes } from "./publish-manifest.ts";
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

test("a recording's start, world files and chunks are its stream", () => {
  const files = [
    file("start.bin.br", 10),
    file("worlds/0000.bin.br", 40),
    file("chunks/000000.bin.br", 60),
    file("cursors/000.bin.br", 4),
    file("manifest.json", 3),
    file("thumbnail.png", 9),
  ];
  assert.deepEqual(recordingBytes(files), { stream: 110, tracks: 0, other: 7 });
});

test("the manifest lists files in path order and totals them", () => {
  const manifest = buildManifest({
    key: keyFor(identity),
    replay: { id: "ab", fileName: "a.sdfz", sha256: "11", map: "m" },
    summary,
    files: [file("thumbnail.png", 4), file("manifest.json", 2), file("start.bin.br", 2)],
    content: [{ ...file("pool/ab/x.gz", 9), group: "models" }],
  });
  assert.deepEqual(
    manifest.files.map((f) => f.path),
    ["manifest.json", "start.bin.br", "thumbnail.png"],
  );
  assert.equal(manifest.totals.bytes, 8);
  assert.equal(manifest.totals.thumbnail, 4);
  assert.deepEqual(manifest.totals.content, { files: 1, bytes: 9 });
});
