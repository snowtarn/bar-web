// A recording's manifest.json: what it is a recording of, how it is encoded,
// and its files (the header, the chunks, the chunks' optional track files, the
// list of game files a viewer needs, the map's height files) with their sizes and hashes. The
// chunk list is the index: chunk k holds frames [firstFrame, firstFrame + frames).
import { LAYOUT_VERSION } from "../../../scene/dist/interface.js";
import { type ColumnInfo, strangeColumn } from "../format7/columns.ts";
import type { Quantisation } from "./quantise.ts";

export const FORMAT_NAME = "bar-recorded-stream";
// The stored format's version (docs/recorded-stream.md): a player plays recordings of the
// versions it reads and of its renderer's render interface version. Version 6 may name the
// map's height files (`heights`), and then its header holds no heightmap; version 5 never does.
// Version 7 (docs/recorded-stream-7.md) has an index of its own, read as a manifest (read-manifest.ts).
export const FORMAT_VERSION = 6;
export const READ_VERSIONS: readonly number[] = [5, 6, 7];
const NEWEST = Math.max(...READ_VERSIONS);
const NAMED_COLUMNS = 7; // from this version on, a recording is not tied to the interface version

// The tracks a recording may carry, each a file per chunk. The view, details
// and sound tracks are optional, and a player fetches them only while they are
// used; with a sound track, the chunks hold no Sound events (sound-track.ts),
// without one, they hold them. The terrain track (terrain-track.ts) is part of
// the stream: a chunk has a terrain file when its ground differs from the
// header's heightmap at its start or changes in it, and a player always fetches it. A chunk of
// format 7 has all of its tracks in its one file, and names none.
export const TRACKS = ["view", "details", "sound", "terrain"] as const;
export type Track = (typeof TRACKS)[number];

export interface ManifestFile {
  file: string; // relative to the manifest
  bytes: number;
  unpacked?: number; // bytes once the browser unpacked it (format 7)
  sha256: string;
}

export interface ManifestChunk extends ManifestFile {
  firstFrame: number;
  frames: number;
  tracks?: Partial<Record<Track, ManifestFile>>;
  world?: ManifestFile; // read with the chunk, and shared with those beside it (format 7)
}

// The map's heights in files of their own (heights.ts), shared by the recordings on the map:
// the coarse file for the first picture, then the full file. Relative to the manifest, as
// every file it names.
export interface MapHeights {
  full: ManifestFile;
  coarse: ManifestFile;
}

export interface Manifest {
  format: string;
  formatVersion: number;
  interfaceVersion: number; // the render interface it was recorded through
  replay: {
    id: string;
    fileName?: string; // a game recorded live has no file
    sha256?: string;
    engineVersion: string;
    gameVersion: string;
    map: string;
  };
  frames: { first: number; last: number; count: number; perSecond: number };
  chunkFrames: number;
  segmentFrames: number;
  tier: string; // full, thin or lossless (the encoder's name for its quantisation)
  quantisation?: Quantisation; // what the chunks keep of each field (also in each chunk's header)
  encoding: string; // the files' Content-Encoding: br, zstd or identity
  compressor: string;
  allyTeams: number; // in the view track
  tracks: Track[];
  header: ManifestFile;
  assets?: ManifestFile; // the game's files a viewer needs (assets.json)
  heights?: MapHeights; // without it, the header holds the heightmap
  chunks: ManifestChunk[];
}

type Versioned = Pick<Manifest, "formatVersion"> & { columns?: ColumnInfo[] };

/** A recording that only a player newer than this one can play: the site was updated since. */
export function isNewerFormat(m: Versioned): boolean {
  return m.formatVersion > NEWEST || strangeColumn(m.columns ?? []) !== undefined;
}

export function checkManifest(m: Manifest): void {
  if (m.format !== FORMAT_NAME) throw new Error(`not a recording (format ${m.format})`);
  if (m.formatVersion < NAMED_COLUMNS && m.interfaceVersion !== LAYOUT_VERSION)
    throw new Error(
      `recording of render interface version ${m.interfaceVersion}; this renderer reads ${LAYOUT_VERSION} (record the replay again with a current engine)`,
    );
  if (isNewerFormat(m))
    throw new Error(
      `recording format version ${m.formatVersion}; this player reads up to version ${NEWEST} (the site was updated: reload the page)`,
    );
  if (!READ_VERSIONS.includes(m.formatVersion))
    throw new Error(
      `recording format version ${m.formatVersion}; this player reads versions ${READ_VERSIONS.join(", ")} (encode the recording again from its raw file)`,
    );
}

// The chunk holding `frame` (the first or last if it is outside the recording).
export function chunkIndexOf(m: Manifest, frame: number): number {
  let lo = 0;
  let hi = m.chunks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((m.chunks[mid]?.firstFrame as number) <= frame) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
