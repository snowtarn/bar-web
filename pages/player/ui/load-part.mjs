// A part of the page loaded when first needed. A host keeps only its current version's files, so
// a page opened before a deploy can find the part gone: that is "updated", offering a reload, or
// "offline", never a misleading failure.

import { PageProblem } from "./page-problem.mjs";

export async function loadPart(load, env = globalThis) {
  try {
    return await load();
  } catch (cause) {
    const offline = env.navigator?.onLine === false;
    throw new PageProblem(offline ? "offline" : "updated", { cause });
  }
}
