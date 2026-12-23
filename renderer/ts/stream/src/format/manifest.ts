// A recording as the player works with it, made of its manifest.json (the index:
// format7/index-file.ts): what it is a recording of, how it is encoded, and its files with their
// sizes and hashes. Chunk k holds frames [firstFrame, firstFrame + frames).
import type { ColumnInfo } from "../format7/columns.ts";

// What a recording holds beside its frames, which a player reads only while it is used: what each
// side sees, the units' details, the sounds. The terrain, the ground's changes, is always read. All
// of them lie in the chunk's own file.
export type Track = "view" | "details" | "sound" | "terrain";

export interface ManifestFile {
  file: string; // relative to the manifest
  bytes: number;
  sha256: string;
}

// A file of columns (format7/columns.ts).
export interface ColumnFile extends ManifestFile {
  unpacked: number; // bytes once the browser unpacked it
}

export interface ManifestChunk extends ColumnFile {
  firstFrame: number;
  frames: number;
  world: ColumnFile; // read with the chunk, and shared with those beside it
  worldFrame: number; // the first frame of the first chunk with that world file
}

// The map's heights (heights.ts), shared by the recordings on the map: the coarse file for the
// first picture, then the full file.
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
  encoding: string; // the files' Content-Encoding: br, zstd or identity
  compressor: string;
  allyTeams: number; // the sides whose view it has
  start: ColumnFile; // the game's tables, before the first frame
  heights: MapHeights;
  assets?: ManifestFile; // the game's files a viewer needs (assets.json)
  columns: ColumnInfo[]; // the schema of its files
  chunks: ManifestChunk[];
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
