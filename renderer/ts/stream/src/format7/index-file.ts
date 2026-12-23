// The index of a format 7 recording (its manifest.json, docs/recorded-stream-7.md), and the same as
// the manifest that the player's fetching and seeking work with.
import type { Manifest, ManifestChunk, ManifestFile, MapHeights } from "../format/manifest.ts";
import type { ColumnInfo } from "./columns.ts";

export const INDEX_VERSION = 7;

export interface ChunkEntry extends ManifestFile {
  firstFrame: number;
  frames: number;
  world: number; // the place of its world file in the index's `worlds`
}

export interface Index
  extends Pick<
    Manifest,
    | "format"
    | "formatVersion"
    | "interfaceVersion"
    | "replay"
    | "frames"
    | "chunkFrames"
    | "encoding"
    | "compressor"
    | "allyTeams"
    | "assets"
  > {
  start: ManifestFile;
  heights: MapHeights;
  columns: ColumnInfo[];
  worlds: ManifestFile[];
  chunks: ChunkEntry[];
}

/** A manifest made of a format 7 index. */
export interface Manifest7 extends Manifest {
  columns: ColumnInfo[];
  chunks: Chunk7[];
}

export interface Chunk7 extends ManifestChunk {
  world: ManifestFile;
  worldFrame: number; // the first frame of the first chunk with that world file
}

export function manifestOf({ start, worlds, chunks, ...same }: Index): Manifest7 {
  const worldFrame = (world: number) => chunks.find((c) => c.world === world)?.firstFrame as number;
  return {
    ...same,
    segmentFrames: same.chunkFrames,
    tier: "full",
    tracks: ["view", "details", "sound", "terrain"],
    header: start,
    chunks: chunks.map((c) => ({
      ...c,
      world: worlds[c.world] as ManifestFile,
      worldFrame: worldFrame(c.world),
    })),
  };
}
