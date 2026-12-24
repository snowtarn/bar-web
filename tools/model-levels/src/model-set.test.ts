import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { MODEL_SET } from "../../../renderer/ts/assets/src/model-set.ts";
import { writeModelSet } from "./model-set.ts";

test("an overlay's levels and textures are stored by their hash and listed", async () => {
  const folder = mkdtempSync(join(tmpdir(), "model-set-"));
  const overlay = join(folder, "overlay");
  for (const name of ["levels", "unittextures"])
    mkdirSync(join(overlay, name), { recursive: true });
  writeFileSync(join(overlay, "levels/index.json"), '{"models":{"a.s3o":{}}}');
  writeFileSync(join(overlay, "levels/a.0.level"), "level");
  writeFileSync(join(overlay, "unittextures/A_color.dds"), "colour");
  await writeModelSet(overlay, folder);
  const stored = (path: string) => readFileSync(join(folder, "content", path));
  const { models, files } = JSON.parse(stored(MODEL_SET).toString());
  assert.deepEqual(models, { "a.s3o": {} });
  const contents = files.map((f: { path: string; url: string }) => [
    f.path,
    gunzipSync(stored(f.url)).toString(),
  ]);
  assert.deepEqual(contents, [
    ["levels/a.0.level", "level"],
    ["unittextures/a_color.dds", "colour"],
  ]);
});
