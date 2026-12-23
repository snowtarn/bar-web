import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYOUT_VERSION } from "../../../scene/dist/interface.js";
import {
  checkManifest,
  FORMAT_NAME,
  FORMAT_VERSION,
  isNewerFormat,
  type Manifest,
  READ_VERSIONS,
} from "./manifest.ts";

const manifest = (changes: Partial<Manifest>) =>
  ({
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    interfaceVersion: LAYOUT_VERSION,
    ...changes,
  }) as Manifest;

test("a recording of the player's format and interface versions is read", () => {
  assert.doesNotThrow(() => checkManifest(manifest({})));
});

test("a recording of another interface version is refused, saying what to do", () => {
  assert.throws(
    () => checkManifest(manifest({ interfaceVersion: LAYOUT_VERSION - 1 })),
    /render interface version \d+; this renderer reads \d+ \(record the replay again/,
  );
});

test("a recording of the format version before, which holds its heights in the header, is read", () => {
  assert.doesNotThrow(() => checkManifest(manifest({ formatVersion: 5 })));
});

test("a recording of an older format version is refused, saying what to do", () => {
  assert.throws(
    () => checkManifest(manifest({ formatVersion: 4 })),
    /format version 4; this player reads versions 5, 6, 7 \(encode the recording again from its raw file\)/,
  );
});

test("a recording of a newer format version is refused as a sign of a newer site", () => {
  const newer = manifest({ formatVersion: Math.max(...READ_VERSIONS) + 1 });
  assert.equal(isNewerFormat(newer), true);
  assert.equal(isNewerFormat(manifest({})), false);
  assert.throws(() => checkManifest(newer), /reads up to version \d+ \(the site was updated/);
});

test("so is one with a column that must be known and is not", () => {
  const columns = [{ name: "gravity", encoding: "varint", needed: true }];
  assert.equal(isNewerFormat({ formatVersion: 7, columns }), true);
  assert.equal(isNewerFormat({ formatVersion: 7, columns: [] }), false);
});
