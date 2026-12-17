// A skirmish's failure: a plain error before the first picture, since the loading screen shows
// it, else a page problem card.

import { PageProblem } from "../ui/page-problem.mjs";

// Out-of-memory as WebAssembly, the browser and Emscripten word it.
const OUT_OF_MEMORY =
  /out of memory|could not allocate|cannot enlarge memory|aborted\(oom\)|array buffer allocation failed/i;

export function gameFailure(result) {
  if (result.firstPictureMs === null || result.firstPictureMs === undefined)
    return new Error(result.error);
  const kind = OUT_OF_MEMORY.test(result.error) ? "outOfMemory" : "gameStopped";
  return new PageProblem(kind, { cause: result.error });
}
