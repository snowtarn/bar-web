// A manifest for the playback buffer's tests: one chunk of 240 frames
// (8 s at 30 a second) per entry of `sizes`, its main file of that many bytes,
// view and details tracks of `track` bytes each and a sound track of 100.
import { FORMAT_NAME, FORMAT_VERSION, type Manifest } from "../format/manifest.ts";
import { LOSSLESS } from "../format/quantise.ts";

export const main = (k: number) => `chunks/${String(k).padStart(6, "0")}.bin.br`;
export const view = (k: number) => `chunks/${String(k).padStart(6, "0")}.view.bin.br`;
export const sound = (k: number) => `chunks/${String(k).padStart(6, "0")}.sound.bin.br`;
export const details = (k: number) => `chunks/${String(k).padStart(6, "0")}.details.bin.br`;

const file = (name: string, bytes: number) => ({ file: name, bytes, sha256: "0" });

export function bufferManifest(sizes: number[], track = 1000): Manifest {
  return {
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    interfaceVersion: 10,
    replay: { id: "r", fileName: "r", sha256: "0", engineVersion: "e", gameVersion: "g", map: "m" },
    frames: { first: 0, last: sizes.length * 240 - 1, count: sizes.length * 240, perSecond: 30 },
    chunkFrames: 240,
    segmentFrames: 30,
    tier: "full",
    quantisation: LOSSLESS,
    encoding: "br",
    compressor: "test",
    allyTeams: 2,
    tracks: ["view", "details", "sound"],
    header: file("header.bin.br", 5000),
    chunks: sizes.map((bytes, k) => ({
      ...file(main(k), bytes),
      firstFrame: k * 240,
      frames: 240,
      tracks: {
        view: file(view(k), track),
        details: file(details(k), track),
        sound: file(sound(k), 100),
      },
    })),
  };
}
