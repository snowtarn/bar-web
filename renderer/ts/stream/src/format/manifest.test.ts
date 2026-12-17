import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYOUT_VERSION } from "../../../scene/dist/interface.js";
import { checkManifest, FORMAT_NAME, FORMAT_VERSION, type Manifest } from "./manifest.ts";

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

test("a recording of another format version is refused, saying what to do", () => {
  assert.throws(
    () => checkManifest(manifest({ formatVersion: FORMAT_VERSION - 1 })),
    /format version \d+; this player reads version \d+ \(encode the recording again from its raw file\)/,
  );
});
