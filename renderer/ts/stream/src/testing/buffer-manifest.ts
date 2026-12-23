// A manifest for the playback buffer's tests: one chunk of 240 frames (8 s at 30 a second) per
// entry of `sizes`, its file of that many bytes and as many unpacked, and a small world file that
// all chunks share.
import type { Manifest } from "../format/manifest.ts";
import { FORMAT_NAME, INDEX_VERSION } from "../format7/index-file.ts";

export const main = (k: number) => `chunks/${String(k).padStart(6, "0")}.bin.br`;
export const WORLD = "worlds/0000.bin.br";
export const WORLD_BYTES = 10;

const file = (name: string, bytes: number, unpacked = bytes) => ({
  file: name,
  bytes,
  unpacked,
  sha256: "0",
});

/** @param unpacked of each chunk's file (none: as many as over the link) */
export function bufferManifest(sizes: number[], unpacked?: number): Manifest {
  return {
    format: FORMAT_NAME,
    formatVersion: INDEX_VERSION,
    interfaceVersion: 10,
    replay: { id: "r", fileName: "r", sha256: "0", engineVersion: "e", gameVersion: "g", map: "m" },
    frames: { first: 0, last: sizes.length * 240 - 1, count: sizes.length * 240, perSecond: 30 },
    chunkFrames: 240,
    encoding: "br",
    compressor: "test",
    allyTeams: 2,
    start: file("start.bin.br", 5000),
    heights: { coarse: file("coarse.br", 100), full: file("full.br", 100) },
    columns: [],
    chunks: sizes.map((bytes, k) => ({
      ...file(main(k), bytes, unpacked),
      firstFrame: k * 240,
      frames: 240,
      world: file(WORLD, WORLD_BYTES),
      worldFrame: 0,
    })),
  };
}
