import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FORMAT_NAME,
  INDEX_VERSION,
  isNewerFormat,
  isOlderFormat,
  readManifest,
} from "./index-file.ts";

const file = { file: "x", bytes: 1, unpacked: 1, sha256: "s" };
const index = (more = {}, inChunk = {}) => ({
  format: FORMAT_NAME,
  formatVersion: INDEX_VERSION,
  interfaceVersion: 1, // not the player's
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

const read = (more = {}, inChunk = {}) => readManifest(JSON.stringify(index(more, inChunk)));

// What format 6 and those before it had.
const oldManifest = { header: file, tracks: ["view"], tier: "full", chunks: [{ ...file }] };
const withoutWorlds = { worlds: undefined, start: undefined, columns: undefined };

test("an index is read as a manifest, also of a game without a file and of another interface", () => {
  const manifest = read();
  assert.equal(manifest.chunks[0]?.bytes, 4);
  assert.equal(manifest.chunks[0]?.world.bytes, 5);
});

test("fields of the index that the player does not know are ignored", () => {
  const unknown = { weather: { rain: 1 } };
  assert.equal(read(unknown, unknown).chunks[0]?.world.bytes, 5);
});

test("a recording of an older format version is refused, saying what to do", () => {
  for (const formatVersion of [5, 6]) {
    const old = { ...withoutWorlds, ...oldManifest, formatVersion };
    assert.throws(() => read(old), /format version \d; this player reads version 7 \(encode/);
    assert.equal(isNewerFormat({ formatVersion }), false);
  }
});

test("a recording of a newer format version is refused as a sign of a newer site", () => {
  const formatVersion = INDEX_VERSION + 1;
  assert.equal(isNewerFormat({ formatVersion }), true);
  assert.throws(() => read({ formatVersion }), /the site was updated/);
});

test("so is one with a column that must be known and is not", () => {
  const columns = [{ name: "gravity", encoding: "varint", needed: true }];
  assert.equal(isNewerFormat({ formatVersion: INDEX_VERSION, columns }), true);
  assert.throws(() => read({ columns }), /the site was updated/);
});

test("what is no recording is refused", () => {
  assert.throws(() => read({ format: "something else" }), /not a recording/);
});

test("a recording of an earlier version is older, one of the player's own is not", () => {
  assert.equal(isOlderFormat({ formatVersion: INDEX_VERSION - 1 }), true);
  assert.equal(isOlderFormat({ formatVersion: INDEX_VERSION }), false);
});

const damaged: [string, object, object?][] = [
  ["frames.first", { frames: undefined }],
  ["frames.count", { frames: { first: 0, last: 239, count: 1e9, perSecond: 30 } }],
  ["frames.perSecond", { frames: { first: 0, last: 239, count: 240, perSecond: 0 } }],
  ["frames.last", { frames: { first: 0, last: 499, count: 500, perSecond: 30 } }],
  ["chunks", { chunks: {} }],
  ["start.file", { start: { ...file, file: 7 } }],
  ["heights.full.file", { heights: {} }],
  ["columns[0].name", { columns: [null] }],
  ["worlds[0].unpacked", { worlds: [{ ...file, unpacked: 1e12 }] }],
  ["chunks[0].firstFrame", {}, { firstFrame: 10 }],
  ["chunks[0].frames", {}, { frames: 0 }],
  ["chunks[0].world", {}, { world: 2 }],
];

for (const [place, more, inChunk] of damaged)
  test(`an index with a wrong ${place} is refused, naming it`, () => {
    assert.throws(
      () => read(more, inChunk),
      (e: Error) => e.message.includes(`(${place})`),
    );
  });
