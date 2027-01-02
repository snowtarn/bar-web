import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReplayIdentity } from "../encode/identity.ts";
import { keyFor, keyName, keyPath, optionsHash, ownKeyName } from "./key.ts";

const replay: ReplayIdentity = {
  id: "cbb8086b6cc2a20ac6cf46905768f95d",
  fileName: "a.sdfz",
  sha256: "00",
  engineVersion: "2026.09.03",
  gameVersion: "Beyond All Reason test-1",
  map: "Isidis crack 1.1",
};

test("the folder name carries the format and interface versions", () => {
  assert.match(keyName(keyFor(replay)), /^i\d+-f\d+-full-[0-9a-f]{8}$/);
});

test("the key's path holds the replay's id, the engine version and the key", () => {
  assert.match(
    keyPath(keyFor(replay)),
    /^recordings\/cbb8086b6cc2a20ac6cf46905768f95d\/2026\.09\.03\/i\d+-f\d+-full-/,
  );
});

test("the same input gives the same folder", () => {
  assert.equal(keyName(keyFor(replay)), keyName(keyFor({ ...replay })));
});

test("a draft's compressor gives another folder; the default compressor the default one", () => {
  const usual = keyName(keyFor(replay));
  assert.notEqual(keyName(keyFor(replay, "brotli-5")), usual);
  assert.equal(keyName(keyFor(replay, "brotli-9")), usual);
});

test("another side files version gives another folder", () => {
  const key = keyFor(replay);
  assert.notEqual(keyName(key), keyName({ ...key, sideFilesVersion: key.sideFilesVersion + 1 }));
});

test("another recording version gives another folder", () => {
  const key = keyFor(replay);
  assert.notEqual(keyName(key), keyName({ ...key, recordingVersion: key.recordingVersion + 1 }));
});

// A name that changes by accident would have every replay made and uploaded again.
test("the options give the hash that what is published has", () => {
  const versions = { layoutVersion: 1, sideFilesVersion: 5, recordingVersion: 1 };
  assert.equal(optionsHash({ ...keyFor(replay), ...versions }), "bc0848cb");
});

test("every replay of this tool has the same folder name", () => {
  assert.equal(ownKeyName(), keyName(keyFor(replay)));
});
