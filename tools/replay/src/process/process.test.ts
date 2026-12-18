import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { filesUnder, recordedEarlier } from "./process.ts";

test("a stream's files are listed with forward slashes, sorted", () => {
  const dir = tempDir();
  mkdirSync(join(dir, "chunks"));
  for (const path of ["manifest.json", "chunks/000001.bin.br", "chunks/000000.bin.br"])
    writeFileSync(join(dir, path), "");
  assert.deepEqual(filesUnder(dir), [
    "chunks/000000.bin.br",
    "chunks/000001.bin.br",
    "manifest.json",
  ]);
});

test("only a whole raw recording that did not fail counts as recorded", () => {
  const raw = join(tempDir(), "raw.gz");
  assert.equal(recordedEarlier(raw), false);
  writeFileSync(`${raw}.complete`, "");
  assert.equal(recordedEarlier(raw), true);
  writeFileSync(`${raw}.failed`, "");
  assert.equal(recordedEarlier(raw), false);
});
