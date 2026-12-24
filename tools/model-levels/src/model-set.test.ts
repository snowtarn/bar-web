import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { readDds } from "../../../renderer/ts/assets/src/dds.ts";
import { MODEL_SET } from "../../../renderer/ts/assets/src/model-set.ts";
import { buildDds } from "../../../renderer/ts/assets/src/testing/fixtures.ts";
import { halfOf, writeModelSet } from "./model-set.ts";

// A colour texture of `width` x 4 texels: its largest level and the next one.
const texture = (width: number) =>
  buildDds({ width, height: 4, mips: 2, format: "DXT5", dataBytes: width * 4 + width * 2 });

test("an overlay's levels and textures are stored by their hash and listed", async () => {
  const folder = mkdtempSync(join(tmpdir(), "model-set-"));
  const overlay = join(folder, "overlay");
  for (const name of ["levels", "unittextures"])
    mkdirSync(join(overlay, name), { recursive: true });
  writeFileSync(join(overlay, "levels/index.json"), '{"models":{"a.s3o":{}}}');
  writeFileSync(join(overlay, "levels/a.0.level"), "level");
  writeFileSync(join(overlay, "unittextures/A_color.dds"), texture(2048));
  await writeModelSet(overlay, folder);
  const stored = (path: string) => readFileSync(join(folder, "content", path));
  const { models, files } = JSON.parse(stored(MODEL_SET).toString());
  assert.deepEqual(models, { "a.s3o": {} });
  const contents = files.map((f: { path: string; url: string }) => [
    f.path,
    new Uint8Array(gunzipSync(stored(f.url))),
  ]);
  assert.deepEqual(contents, [
    ["levels/a.0.level", new TextEncoder().encode("level")],
    ["unittextures/a_color.dds", texture(2048)],
    ["unittextures/a_color.dds.1024", halfOf(texture(2048))],
  ]);
});

test("a texture's middle step is 1024 texels large, and a smaller texture has none", () => {
  const half = halfOf(texture(2048));
  assert.equal(half && readDds(half).width, 1024);
  assert.equal(halfOf(texture(1024)), null);
});
