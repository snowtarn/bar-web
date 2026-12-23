// A made-up manifest for the harness's tests: chunks of 240 frames at 30 a second.
import type { Manifest } from "./stretches.ts";

const pad = (i: number) => String(i).padStart(6, "0");

export const chunk = (i: number) => `chunks/${pad(i)}.bin.br`;
export const WORLD = "worlds/0000.bin.br";

// One chunk per entry of `sizes` (its file's bytes); all of them share one world file.
export function manifestOf(sizes: number[]): Manifest {
  return {
    replay: { id: "r" },
    frames: { first: 0, last: sizes.length * 240 - 1, perSecond: 30 },
    worlds: [{ file: WORLD, bytes: 100 }],
    chunks: sizes.map((bytes, i) => ({
      file: chunk(i),
      bytes,
      firstFrame: i * 240,
      frames: 240,
      world: 0,
    })),
  };
}

// A resource timing entry for a file of the made-up recording.
export const fetched = (file: string, end: number, transferSize = 1000) => ({
  name: `http://localhost:1/recordings/r/e/k/${file}?sha256=abc`,
  start: end - 100,
  end,
  transferSize,
});
