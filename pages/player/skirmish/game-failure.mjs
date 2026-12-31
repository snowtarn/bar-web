// A skirmish's failure: a plain error while the loading screen is there, which shows it, else a page
// problem card.

import { WASM64 } from "../../ui/engine-support.mjs";
import { PageProblem } from "../ui/page-problem.mjs";
import { filesProblem } from "../viewer/engine-problems.mjs";

// Out-of-memory as WebAssembly, the browser and Emscripten word it.
const OUT_OF_MEMORY =
  /out of memory|could not allocate|cannot enlarge memory|aborted\(oom\)|array buffer allocation failed/i;

export const CONNECTION_LOST = "the connection to the game was lost";
export const GPU_LOST = "the graphics device was lost";

const noPicture = (result) => result.firstPictureMs === null || result.firstPictureMs === undefined;

// The loading screen goes once the engine's map shows, some time before the first picture of a game.
const onLoadingScreen = (result) =>
  noPicture(result) && !result.phases?.some(({ phase }) => phase === "shown");

// `hosting`: our page served the game to a room, so a reload would not bring it back.
export function gameFailure(result, { hosting = false } = {}) {
  if (result.error === GPU_LOST) return new PageProblem(hosting ? "hostGpuLost" : "gpuLost");
  if (result.error === CONNECTION_LOST) return new PageProblem("gameLost");
  if (result.cannotDraw) return new PageProblem("cannotDraw", { cause: result.cannotDraw });
  if (onLoadingScreen(result))
    return Object.assign(new Error(result.error), { shown: true, host: result.host });
  const files = filesProblem(result);
  if (files) return files;
  const kind = OUT_OF_MEMORY.test(result.error) ? "outOfMemory" : "gameStopped";
  return new PageProblem(kind, { cause: result.error });
}

// The 64-bit engine's own failures at the start, which its 32-bit build has not: the browser
// could not give it its memory, or reads wrongly above 4 GiB (replay/wide-memory.mjs).
const WASM64_ONLY = /V8 Liftoff bug/;

// Why to try the game again on wasm32, or null: only where the page chose wasm64 itself (`asked`:
// wasm= in the address), so a second failure is told.
export function wasm32Reason(result, arch, asked) {
  if (asked || arch !== WASM64 || !result.error || !noPicture(result)) return null;
  if (OUT_OF_MEMORY.test(result.error)) return "memory";
  return WASM64_ONLY.test(result.error) ? "wrong_reads" : null;
}

// This address on wasm32.
export function wasm32Address(href) {
  const url = new URL(href);
  url.searchParams.set("wasm", "32");
  return url.href;
}
