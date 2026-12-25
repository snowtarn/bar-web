// Smaller copies of the decal atlases: the page draws them from the level of DECAL_ATLAS_SIZE
// down, a sixteenth of the craters' files. A copy is a pool file as any other.
import { createHash } from "node:crypto";
import { crc32, gzipSync } from "node:zlib";
import type { SmallerFile } from "../../../../pages/player/data/bundles.mjs";
import { poolPath } from "../../../../pages/player/data/rapid.mjs";
import { ddsBytesUpTo } from "../../../../renderer/ts/assets/src/dds.ts";
import { DECAL_ATLAS, DECAL_NORMALS } from "../../../../renderer/ts/scene/src/effects/craters.ts";
import { PLATE_ATLAS } from "../../../../renderer/ts/scene/src/overlays/ground-plates.ts";
import { DECAL_ATLAS_SIZE } from "../encode/asset-set.ts";
import type { GameFile } from "./groups.ts";
import { contentOf, type PackStore } from "./make.ts";

const ATLASES = [DECAL_ATLAS, DECAL_NORMALS, PLATE_ATLAS];

async function makeCopy(file: GameFile, store: PackStore): Promise<SmallerFile> {
  const whole = contentOf(file.md5, await store.read(file.md5));
  const copy = ddsBytesUpTo(new Uint8Array(whole), DECAL_ATLAS_SIZE);
  const md5 = createHash("md5").update(copy).digest("hex");
  await store.put(poolPath(md5), gzipSync(copy, { level: 9 }));
  return { md5, crc32: crc32(copy), size: copy.length };
}

/** The copies of the version's atlases, by the md5 of the whole ones. */
export async function makeCopies(
  files: GameFile[],
  store: PackStore,
): Promise<Record<string, SmallerFile>> {
  const copies: Record<string, SmallerFile> = {};
  for (const file of files.filter((f) => ATLASES.includes(f.name.toLowerCase())))
    copies[file.md5] = await makeCopy(file, store);
  return copies;
}
