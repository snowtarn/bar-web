import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { changeManifest } from "./recording-manifest.ts";

const ASSETS = { file: "assets.json", bytes: 1, sha256: "aa" };

/** A stored manifest's text after its asset list was named. */
async function changed(manifest: object): Promise<string> {
  const dir = tempDir();
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  await changeManifest(dir, { assets: ASSETS });
  return readFileSync(join(dir, "manifest.json"), "utf8");
}

test("a format 7 index keeps everything else and stays on one line", async () => {
  const index = { formatVersion: 7, chunks: [{ file: "chunks/000000.bin.br", world: 0 }] };
  const text = await changed(index);
  assert.deepEqual(JSON.parse(text), { ...index, assets: ASSETS });
  assert.equal(text.trimEnd().includes("\n"), false);
});

test("a format 6 manifest is indented as before", async () => {
  const manifest = { formatVersion: 6, chunks: [] };
  assert.equal(
    await changed(manifest),
    `${JSON.stringify({ ...manifest, assets: ASSETS }, null, 1)}\n`,
  );
});
