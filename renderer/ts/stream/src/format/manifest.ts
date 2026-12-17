// A recording's manifest.json: what it is a recording of, how it is encoded,
// and its files (the header, the chunks, the chunks' optional track files, the
// list of game files a viewer needs) with their sizes and hashes. The chunk
// list is the index: chunk k holds frames [firstFrame, firstFrame + frames).
import { LAYOUT_VERSION } from "../../../scene/dist/interface.js";
import type { Quantisation } from "./quantise.ts";

export const FORMAT_NAME = "bar-recorded-stream";
// The stored format's version (docs/recorded-stream.md): a player plays only
// recordings of its own version and of its renderer's render interface version.
export const FORMAT_VERSION = 5;

// The tracks a recording may carry, each a file per chunk. The view, details
// and sound tracks are optional, and a player fetches them only while they are
// used; with a sound track, the chunks hold no Sound events (sound-track.ts),
// without one, they hold them. The terrain track (terrain-track.ts) is part of
// the stream: a chunk has a terrain file when its ground differs from the
// header's heightmap at its start or changes in it, and a player always fetches it.
export const TRACKS = ["view", "details", "sound", "terrain"] as const;
export type Track = (typeof TRACKS)[number];

export interface ManifestFile {
  file: string; // relative to the manifest
  bytes: number;
  sha256: string;
}

export interface ManifestChunk extends ManifestFile {
  firstFrame: number;
  frames: number;
  tracks?: Partial<Record<Track, ManifestFile>>;
}

export interface Manifest {
  format: string;
  formatVersion: number;
  interfaceVersion: number; // the render interface version the block is in
  replay: {
    id: string;
    fileName: string;
    sha256: string;
    engineVersion: string;
    gameVersion: string;
    map: string;
  };
  frames: { first: number; last: number; count: number; perSecond: number };
  chunkFrames: number;
  segmentFrames: number;
  tier: string; // full, thin or lossless (the encoder's name for its quantisation)
  quantisation: Quantisation; // what the chunks keep of each field (also in each chunk's header)
  encoding: string; // the files' Content-Encoding: br, zstd or identity
  compressor: string;
  allyTeams: number; // in the view track
  tracks: Track[];
  header: ManifestFile;
  assets?: ManifestFile; // the game's files a viewer needs (assets.json)
  chunks: ManifestChunk[];
}

export function checkManifest(m: Manifest): void {
  if (m.format !== FORMAT_NAME) throw new Error(`not a recording (format ${m.format})`);
  if (m.interfaceVersion !== LAYOUT_VERSION)
    throw new Error(
      `recording of render interface version ${m.interfaceVersion}; this renderer reads ${LAYOUT_VERSION} (record the replay again with a current engine)`,
    );
  if (m.formatVersion !== FORMAT_VERSION)
    throw new Error(
      `recording format version ${m.formatVersion}; this player reads version ${FORMAT_VERSION} (encode the recording again from its raw file)`,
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
