// How many frames a second the stream decoder makes on this device:
// a stretch of the recording (from=F, frames=N; default the 8v8's late game
// stretch) read into memory first, then decoded
// on this page's thread as the player's worker decodes it (renderer/ts/stream
// src/bench/decode-rate.ts), repeat=R times. With Chromium's CPU throttling
// (renderer-page.sh decode --cpu-throttle N) this stands in for a slower device.
//   ?rec=URL the recording's directory

import {
  decodeRate,
  stretchInMemory,
} from "../../../../renderer/ts/stream/dist/bench/decode-rate.js";
import { FetchSource } from "../../../../renderer/ts/stream/dist/index.js";

const round = (x) => Math.round(x * 10) / 10;

export async function decodePage(params, status) {
  const rec = new URL(params.get("rec") ?? "/recording/", location.href).href;
  const stretch = {
    from: Number(params.get("from") ?? 82_800),
    frames: Number(params.get("frames") ?? 1_800),
  };
  status.textContent = "reading the stretch";
  const memory = await stretchInMemory(new FetchSource(rec), stretch);
  const runs = [];
  for (let r = 0; r < Number(params.get("repeat") ?? 3); r++) {
    status.textContent = `decoding, run ${r + 1}`;
    runs.push(await decodeRate(memory, stretch));
  }
  const best = runs.reduce((a, b) => (b.framesPerSecond > a.framesPerSecond ? b : a));
  return {
    from: best.from,
    frames: best.frames,
    framesPerSecond: round(best.framesPerSecond),
    all: runs.map((r) => round(r.framesPerSecond)),
    seekMs: round(best.seekMs),
    hardwareConcurrency: navigator.hardwareConcurrency,
  };
}
