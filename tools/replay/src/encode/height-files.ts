// The map's heights out of a recording's header and into height files of their own
// (renderer/ts/stream heights.ts): the full file and the coarse one, stored compressed as the
// recording's other files (Content-Encoding by extension), at the compressor's best: they are
// made once per map and shared by its recordings. A lossless tier keeps its heights in the
// header, as quantising them would lose them.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Patch } from "../../../../renderer/ts/stream/src/block/block-writer.ts";
import { baseHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import {
  coarseGrid,
  encodeHeightGrid,
  fullGrid,
  heightsOf,
  quantise,
} from "../../../../renderer/ts/stream/src/format/heights.ts";
import type {
  ManifestFile,
  MapHeights,
} from "../../../../renderer/ts/stream/src/format/manifest.ts";
import type { TerrainBase } from "../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import { sha256Hex } from "../common/hash.ts";
import { compressorNamed, suffixOf } from "./compress.ts";

/** The files' names in an encoded recording's folder, before their encoding's extension. */
export const HEIGHT_FILE = "heights.bin";
export const COARSE_HEIGHT_FILE = "heights-coarse.bin";

const BEST: Record<string, string> = { br: "brotli-11", zstd: "zstd-19", identity: "none" };

/** The height files' bytes (uncompressed) and the heights they give, as the terrain's base. */
export interface HeightFiles {
  full: Uint8Array;
  coarse: Uint8Array;
  heights: TerrainBase;
}

/** The height files of the heightmap in `base` (a header's base patches). */
export function heightFilesOf(base: Patch[]): HeightFiles {
  const found = baseHeights(base);
  if (!found) throw new Error("no heightmap in the stream's base");
  const { width, height } = found;
  const q = quantise(new Float32Array(found.heights.buffer), width, height);
  return {
    full: encodeHeightGrid(fullGrid(q)),
    coarse: encodeHeightGrid(coarseGrid(q)),
    heights: { heights: new Uint32Array(heightsOf(q).buffer), width, height },
  };
}

/** A file's bytes as stored with `encoding`, compressed at the compressor's best. */
export function compressedHeights(bytes: Uint8Array, encoding: string): Promise<Uint8Array> {
  const best = BEST[encoding];
  if (!best) throw new Error(`no compressor for the encoding ${encoding}`);
  return compressorNamed(best).compress(bytes);
}

function stored(dir: string, name: string, bytes: Uint8Array): ManifestFile {
  writeFileSync(join(dir, name), bytes);
  return { file: name, bytes: bytes.length, sha256: sha256Hex(bytes) };
}

/** Writes the height files into a recording's folder; their entry in its manifest. */
export async function writeHeightFiles(
  dir: string,
  files: HeightFiles,
  encoding: string,
): Promise<MapHeights> {
  const suffix = suffixOf(encoding);
  const [full, coarse] = await Promise.all([
    compressedHeights(files.full, encoding),
    compressedHeights(files.coarse, encoding),
  ]);
  return {
    full: stored(dir, HEIGHT_FILE + suffix, full),
    coarse: stored(dir, COARSE_HEIGHT_FILE + suffix, coarse),
  };
}
