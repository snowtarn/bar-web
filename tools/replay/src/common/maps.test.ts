import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mapArchive } from "./maps.ts";
import { tempDir } from "./testing.ts";

// A content folder whose maps/ holds empty archives with these names.
function contentWithMaps(...files: string[]): string {
  const dir = tempDir();
  mkdirSync(join(dir, "maps"));
  for (const file of files) writeFileSync(join(dir, "maps", file), "");
  return dir;
}

test("a map with an apostrophe in its name is found", () => {
  const dir = contentWithMaps("devil_s_postpiles_1.1.1.sd7");
  assert.equal(
    mapArchive(dir, "Devil's Postpiles 1.1.1"),
    join(dir, "maps", "devil_s_postpiles_1.1.1.sd7"),
  );
});

test("an .sdz archive is found too", () => {
  const dir = contentWithMaps("isle.sdz");
  assert.equal(mapArchive(dir, "Isle"), join(dir, "maps", "isle.sdz"));
});

test("another version of the map, or no maps folder, finds nothing", () => {
  assert.equal(mapArchive(contentWithMaps("isle_1.0.sd7"), "Isle 1.1"), null);
  assert.equal(mapArchive(tempDir(), "Isle"), null);
});
