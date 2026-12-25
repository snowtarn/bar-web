import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { crc32, gunzipSync, gzipSync } from "node:zlib";
import { readDds } from "../../../../renderer/ts/assets/src/dds.ts";
import { buildDds } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { DECAL_ATLAS } from "../../../../renderer/ts/scene/src/effects/craters.ts";
import { makeCopies } from "./copies.ts";

const md5Of = (bytes: Uint8Array) => createHash("md5").update(bytes).digest("hex");

// A DXT1 texture `size` texels a side with all its levels, 8 bytes a block of 4 x 4.
function dds(size: number): Uint8Array {
  const levels = Math.log2(size) + 1;
  const bytes = Array.from({ length: levels }, (_, i) => Math.max(1, size >> (i + 2)) ** 2 * 8);
  const file = Buffer.alloc(128 + bytes.reduce((a, b) => a + b, 0), 7);
  file.fill(0, 0, 128);
  file.write("DDS ", 0, "latin1");
  for (const [at, value] of [
    [4, 124],
    [8, 0x21007],
    [12, size],
    [16, size],
    [28, levels],
    [76, 32],
    [80, 4],
    [108, 0x401008],
  ] as const)
    file.writeUInt32LE(value, at);
  file.write("DXT1", 84, "latin1");
  return file;
}

test("a decal atlas gets a copy from the level that the page draws, named by its own md5", async () => {
  const atlas = dds(4096);
  const md5 = md5Of(atlas);
  const kept = new Map<string, Uint8Array>();
  const files = [
    { name: DECAL_ATLAS, md5, size: atlas.length },
    { name: "unittextures/other.dds", md5: "other", size: 1 },
  ];
  const copies = await makeCopies(files, {
    read: async () => gzipSync(atlas),
    put: async (path, bytes) => kept.set(path, bytes),
  });
  const [[path, stored]] = [...kept] as [[string, Uint8Array]];
  const copy = gunzipSync(stored);
  assert.deepEqual(copies, {
    [md5]: { md5: md5Of(copy), crc32: crc32(copy), size: copy.length },
  });
  assert.equal(path, `pool/${md5Of(copy).slice(0, 2)}/${md5Of(copy).slice(2)}.gz`);
  assert.equal(readDds(new Uint8Array(copy)).width, 1024);
});

const BGRA = { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0xff000000 };
const normals = (format: string, side: number) => {
  const shape = { width: side, height: side, format, dataBytes: 2 ** 22 };
  return buildDds({ ...shape, ...(format ? {} : { rgb: BGRA }) }).fill(127, 128);
};

// The format of each copy that a game with the one file `name` gets.
async function copiesOf(name: string, file: Uint8Array): Promise<string[]> {
  const formats: string[] = [];
  await makeCopies([{ name, md5: md5Of(file), size: file.length }], {
    read: async () => gzipSync(file, { level: 1 }),
    put: async (_, bytes) => formats.push(readDds(new Uint8Array(gunzipSync(bytes))).format),
  });
  return formats;
}

test("a unit's normal map that the game stores uncompressed gets a BC1 copy", async () => {
  const whole = normals("", 1024);
  assert.deepEqual(await copiesOf("unittextures/Some_normal.dds", whole), ["bc1-rgba-unorm"]);
});

test("other unit textures, whose alpha is drawn, and compressed normal maps have no copy", async () => {
  assert.deepEqual(await copiesOf("unittextures/some_color.dds", normals("", 1024)), []);
  const compressed = normals("DXT5", 2048);
  assert.deepEqual(await copiesOf("unittextures/some_normal.dds", compressed), []);
});
