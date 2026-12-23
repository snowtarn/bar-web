import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYOUT_VERSION } from "../../../scene/dist/interface.js";
import { checkManifest, FORMAT_NAME, isNewerFormat } from "./manifest.ts";
import { readManifest } from "./read-manifest.ts";

const file = { file: "x", bytes: 1, sha256: "s" };
const index = (more = {}, inChunk = {}) => ({
  format: FORMAT_NAME,
  formatVersion: 7,
  interfaceVersion: LAYOUT_VERSION,
  replay: { id: "a", engineVersion: "e", gameVersion: "g", map: "m" }, // a live game has no file
  frames: { first: 0, last: 239, count: 240, perSecond: 30 },
  start: file,
  heights: { full: file, coarse: file },
  columns: [],
  worlds: [
    { ...file, bytes: 3 },
    { ...file, bytes: 5 },
  ],
  chunks: [{ ...file, bytes: 4, firstFrame: 0, frames: 240, world: 1, ...inChunk }],
  ...more,
});

test("an index is read as a manifest, also of a game without a file", () => {
  const manifest = readManifest(JSON.stringify(index()));
  checkManifest(manifest);
  assert.equal(isNewerFormat(manifest), false);
  assert.equal(manifest.chunks[0]?.bytes, 4);
  assert.equal(manifest.chunks[0]?.world?.bytes, 5);
});

test("fields of the index that the player does not know are ignored", () => {
  const unknown = { weather: { rain: 1 } };
  const manifest = readManifest(JSON.stringify(index(unknown, unknown)));
  checkManifest(manifest);
  assert.equal(manifest.chunks[0]?.world?.bytes, 5);
});
