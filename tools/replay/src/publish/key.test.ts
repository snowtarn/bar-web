import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReplayIdentity } from "../encode/write.ts";
import { currentKey, defaultOptions, keyFor, keyName, keyPath } from "./key.ts";

const replay: ReplayIdentity = {
  id: "cbb8086b6cc2a20ac6cf46905768f95d",
  fileName: "a.sdfz",
  sha256: "00",
  engineVersion: "2026.09.03",
  gameVersion: "Beyond All Reason test-1",
  map: "Isidis crack 1.1",
};

test("the folder name carries the format and interface versions", () => {
  assert.match(keyName(currentKey(replay)), /^i\d+-f\d+-full-[0-9a-f]{8}$/);
});

test("the key's path holds the replay's id, the engine version and the key", () => {
  assert.match(
    keyPath(currentKey(replay)),
    /^recordings\/cbb8086b6cc2a20ac6cf46905768f95d\/2026\.09\.03\/i\d+-f\d+-full-/,
  );
});

test("other encoding options give another folder", () => {
  const other = { ...defaultOptions(), chunkSeconds: 4 };
  assert.notEqual(keyName(currentKey(replay)), keyName(currentKey(replay, other)));
});

test("the same input gives the same folder", () => {
  assert.equal(keyName(currentKey(replay)), keyName(currentKey({ ...replay })));
});

test("a draft's compressor gives another folder; the default compressor the default one", () => {
  const draft = keyName(currentKey(replay, defaultOptions("brotli-5")));
  assert.notEqual(keyName(currentKey(replay)), draft);
  assert.equal(keyName(currentKey(replay)), keyName(currentKey(replay, defaultOptions())));
});

test("another side files version gives another folder", () => {
  const key = currentKey(replay);
  assert.notEqual(keyName(key), keyName({ ...key, sideFilesVersion: key.sideFilesVersion + 1 }));
});

test("another recording version gives another folder", () => {
  const key = currentKey(replay);
  assert.notEqual(keyName(key), keyName({ ...key, recordingVersion: key.recordingVersion + 1 }));
});

test("a format 7 recording has a folder of its own and one tier", () => {
  const key = keyFor(replay, 7);
  assert.match(keyName(key), /^i\d+-f7-full-[0-9a-f]{8}$/);
  assert.deepEqual(key.options.tiers, ["full"]);
});

test("without a format, the key is format 7's", () => {
  assert.deepEqual(keyFor(replay), keyFor(replay, 7));
  assert.deepEqual(keyFor(replay, 6), currentKey(replay));
});
