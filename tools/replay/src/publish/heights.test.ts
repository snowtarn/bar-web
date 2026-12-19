import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sha256Hex } from "../common/hash.ts";
import { tempDir } from "../common/testing.ts";
import { contentPathOf, heightEntries, sharedHeights, shareHeights } from "./heights.ts";

const entry = (file: string, bytes: Uint8Array) => ({
  file,
  bytes: bytes.length,
  sha256: sha256Hex(bytes),
});
const FULL = Uint8Array.of(1, 2, 3);
const COARSE = Uint8Array.of(4);
const HEIGHTS = {
  full: entry("heights.bin.br", FULL),
  coarse: entry("heights-coarse.bin.br", COARSE),
};

test("a height file is named in the content folder by its hash, its extension kept", () => {
  const hash = sha256Hex(FULL);
  assert.equal(contentPathOf(HEIGHTS.full), `sha256/${hash.slice(0, 2)}/${hash}.br`);
});

test("the manifest names the shared files relative to the recording, for each tier's depth", () => {
  const full = sharedHeights(HEIGHTS, "recordings/r/e/k");
  assert.equal(full.full.file, `../../../../content/${contentPathOf(HEIGHTS.full)}`);
  const thin = sharedHeights(HEIGHTS, "recordings/r/e/k/thin/");
  assert.equal(thin.coarse.file, `../../../../../content/${contentPathOf(HEIGHTS.coarse)}`);
  assert.equal(thin.coarse.sha256, HEIGHTS.coarse.sha256);
});

test("the content entries are in the heights group", () => {
  assert.deepEqual(
    heightEntries(HEIGHTS).map((e) => [e.path, e.group]),
    [
      [contentPathOf(HEIGHTS.coarse), "heights"],
      [contentPathOf(HEIGHTS.full), "heights"],
    ],
  );
});

// A staged recording that names its height files, under an out root.
function staged() {
  const root = tempDir();
  const dir = join(root, ".work", "stage");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "heights.bin.br"), FULL);
  writeFileSync(join(dir, "heights-coarse.bin.br"), COARSE);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ heights: HEIGHTS }));
  return { root, dir };
}

test("sharing moves the files into the content folder and names them there", async () => {
  const { root, dir } = staged();
  const entries = await shareHeights(dir, root, "recordings/r/e/k");
  assert.equal(entries.length, 2);
  assert.deepEqual(
    readFileSync(join(root, "content", contentPathOf(HEIGHTS.full))),
    Buffer.from(FULL),
  );
  assert.equal(existsSync(join(dir, "heights.bin.br")), false);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.heights, sharedHeights(HEIGHTS, "recordings/r/e/k"));
});

test("a recording with its heights in the header shares nothing", async () => {
  const { root, dir } = staged();
  writeFileSync(join(dir, "manifest.json"), "{}");
  assert.deepEqual(await shareHeights(dir, root, "recordings/r/e/k"), []);
});
