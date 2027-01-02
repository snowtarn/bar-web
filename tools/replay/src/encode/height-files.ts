// The map's heights in height files of their own
// (renderer/ts/stream heights.ts): the full file and the coarse one, stored compressed as the
// recording's other files (Content-Encoding by extension), at the compressor's best: they are
// made once per map and shared by its recordings.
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
import { suffixOf } from "./encodings.ts";
import type { Output } from "./output.ts";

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

/** The height files of the heightmap in `base` (a recording's base patches). */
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

/** Writes one file as stored with `encoding`, compressed at the compressor's best. */
async function stored(
  out: Output,
  name: string,
  bytes: Uint8Array,
  encoding: string,
): Promise<ManifestFile> {
  const best = BEST[encoding];
  if (!best) throw new Error(`no compressor for the encoding ${encoding}`);
  const packed = await out.compressorNamed(best).compress(bytes);
  const file = name + suffixOf(encoding);
  out.write(file, packed);
  return { file, bytes: packed.length, sha256: await out.sha256(packed) };
}

/** Writes a recording's height files; their entry in its manifest. */
export async function writeHeightFiles(
  out: Output,
  files: HeightFiles,
  encoding: string,
): Promise<MapHeights> {
  const [full, coarse] = await Promise.all([
    stored(out, HEIGHT_FILE, files.full, encoding),
    stored(out, COARSE_HEIGHT_FILE, files.coarse, encoding),
  ]);
  return { full, coarse };
}
