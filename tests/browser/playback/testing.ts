// A made-up manifest for the harness's tests: chunks of 240 frames at 30 a second.
import type { Manifest } from "./stretches.ts";

const pad = (i: number) => String(i).padStart(6, "0");

// One chunk per entry of `sizes` (main file bytes); each with view and details tracks of `track` bytes.
export function manifestOf(sizes: number[], track = 100): Manifest {
  return {
    replay: { id: "r" },
    frames: { first: 0, last: sizes.length * 240 - 1, perSecond: 30 },
    chunks: sizes.map((bytes, i) => ({
      file: `chunks/${pad(i)}.bin.br`,
      bytes,
      firstFrame: i * 240,
      frames: 240,
      tracks: {
        view: { file: `chunks/${pad(i)}.view.bin.br`, bytes: track },
        details: { file: `chunks/${pad(i)}.details.bin.br`, bytes: track },
      },
    })),
  };
}

// A resource timing entry for a chunk file of the made-up recording.
export const fetched = (file: string, end: number, transferSize = 1000) => ({
  name: `http://localhost:1/recordings/r/e/k/${file}?sha256=abc`,
  start: end - 100,
  end,
  transferSize,
});
