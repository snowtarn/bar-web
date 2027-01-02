import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { decodeHeightGrid } from "../../../../renderer/ts/stream/src/format/heights.ts";
import { FIXTURE } from "../../../../renderer/ts/stream/src/testing/recording.ts";
import { sha256Hex } from "../common/hash.ts";
import { tempDir } from "../common/testing.ts";
import { folderOutput } from "./folder-output.ts";
import { heightFilesOf, writeHeightFiles } from "./height-files.ts";

// The fixture block (a 3 x 2 heightmap of -10, 4, 20, 30, 24, 50) as one patch.
const BASE = [{ offset: 0, bytes: FIXTURE }];

test("the height files hold the map's heights, and give them as the terrain's base", () => {
  const files = heightFilesOf(BASE);
  const full = decodeHeightGrid(files.full);
  assert.deepEqual([full.width, full.height, full.stride], [3, 2, 1]);
  const coarse = decodeHeightGrid(files.coarse);
  assert.deepEqual([coarse.width, coarse.height, coarse.stride], [2, 2, 4]);
  const heights = [...new Float32Array(files.heights.heights.buffer)];
  const exact = [-10, 4, 20, 30, 24, 50];
  heights.forEach((h, i) => {
    assert.ok(Math.abs(h - (exact[i] as number)) <= full.step / 2 + 1e-5);
  });
});

test("a base without a heightmap has no height files", () => {
  assert.throws(() => heightFilesOf([]), /no heightmap/);
});

test("the files are stored compressed as the recording's, and named in its manifest", async () => {
  const dir = tempDir();
  const files = heightFilesOf(BASE);
  const heights = await writeHeightFiles(folderOutput(dir), files, "br");
  assert.deepEqual(
    [heights.full.file, heights.coarse.file],
    ["heights.bin.br", "heights-coarse.bin.br"],
  );
  const stored = readFileSync(join(dir, "heights.bin.br"));
  assert.equal(heights.full.sha256, sha256Hex(stored));
  assert.equal(heights.full.bytes, stored.length);
  assert.deepEqual(new Uint8Array(brotliDecompressSync(stored)), files.full);
});
