// Smaller copies of textures that only the page reads, in place of whole files of which it draws
// less. The decal atlases: from the level of DECAL_ATLAS_SIZE down, a sixteenth of the craters'
// files. The units' normal maps that the game stores uncompressed: as BC1, a tenth of what is
// sent; the shaders leave their alpha out. A copy is a pool file as any other.
import { createHash } from "node:crypto";
import { crc32, gzipSync } from "node:zlib";
import type { SmallerFile } from "../../../../pages/player/data/bundles.mjs";
import { poolPath } from "../../../../pages/player/data/rapid.mjs";
import { ddsBytesUpTo } from "../../../../renderer/ts/assets/src/dds.ts";
import { DECAL_ATLAS, DECAL_NORMALS } from "../../../../renderer/ts/scene/src/effects/craters.ts";
import { PLATE_ATLAS } from "../../../../renderer/ts/scene/src/overlays/ground-plates.ts";
import { DECAL_ATLAS_SIZE } from "../encode/asset-set.ts";
import { asBc1 } from "../textures/bc1.ts";
import type { GameFile } from "./groups.ts";
import { contentOf, type PackStore } from "./make.ts";

const ATLASES = [DECAL_ATLAS, DECAL_NORMALS, PLATE_ATLAS];
const UNIT_NORMALS = /^unittextures\/[^/]*_normal\.dds$/;
const LARGE = 2 ** 22; // a smaller normal map is not worth a copy

type Shrink = (file: Uint8Array) => Uint8Array | null; // null: it is small as it is

const atlasCopy: Shrink = (file) => ddsBytesUpTo(file, DECAL_ATLAS_SIZE);

function shrinkOf({ name, size }: GameFile): Shrink | null {
  const path = name.toLowerCase();
  if (ATLASES.includes(path)) return atlasCopy;
  return UNIT_NORMALS.test(path) && size >= LARGE ? asBc1 : null;
}

async function makeCopy(
  { md5: whole }: GameFile,
  shrink: Shrink,
  store: PackStore,
): Promise<SmallerFile | null> {
  const copy = shrink(new Uint8Array(contentOf(whole, await store.read(whole))));
  if (!copy) return null;
  const md5 = createHash("md5").update(copy).digest("hex");
  await store.put(poolPath(md5), gzipSync(copy, { level: 9 }));
  return { md5, crc32: crc32(copy), size: copy.length };
}

/** The copies of the version's files that have one, by the md5 of the whole files. */
export async function makeCopies(
  files: GameFile[],
  store: PackStore,
): Promise<Record<string, SmallerFile>> {
  const copies: Record<string, SmallerFile> = {};
  for (const file of files) {
    const shrink = shrinkOf(file);
    const copy = shrink && (await makeCopy(file, shrink, store));
    if (copy) copies[file.md5] = copy;
  }
  return copies;
}
