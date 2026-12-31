// The engine page's unhappy starts as PageProblems (player/ui/page-problem.mjs): a device that
// cannot run the engine, a site without one, and a run that ended before anything was drawn.

import { engineOf } from "../../shared/site-engines.mjs";
import { engineMissing, needOf } from "../../ui/engine-support.mjs";
import { deployedRelease, isNewer } from "../../ui/release-watch.mjs";
import { STEPS } from "../replay/loading.mjs";
import { shortageIn } from "../replay/storage-full.mjs";
import { downloadProblem } from "../replay/told-failure.mjs";
import { PageProblem, triedAnyway } from "../ui/page-problem.mjs";
import { neededSize } from "./download-notice.mjs";

// None once the visitor chose to try anyway (params: the page's).
export function deviceProblem(device, kind = "engineMissing", arch = undefined, params = null) {
  if (params && triedAnyway(params)) return null;
  const missing = engineMissing(device, arch);
  // the need's key goes in the message, which reports carry
  return missing ? new PageProblem(kind, { detail: missing, cause: needOf(missing) }) : null;
}

// Whether the browser keeps the engine's files: a private window of Firefox and blocked site data
// refuse. A computer then holds them in memory (shared/content-store/storage-root.mjs), a phone has too little.
export async function keepsFiles({ coarse }, storage = globalThis.navigator?.storage) {
  try {
    await storage.getDirectory();
    return true;
  } catch (error) {
    if (coarse) throw new PageProblem("filesRefused", { cause: error });
    return false;
  }
}

// Anything but 404 counts, so the engine's own loader reports any other trouble.
export async function engineThere(manifest, fetchFn = fetch) {
  try {
    return (await fetchFn(manifest, { method: "HEAD" })).status !== 404;
  } catch {
    return true;
  }
}

// Throws where the engine is gone. Its address holds the release, so a page opened before a later
// one (`own`: this page's) finds it gone too: then a reload helps.
export async function requireEngine(manifest, { own, here = globalThis.location?.href, fetchFn }) {
  if (await engineThere(manifest, fetchFn)) return;
  const updated = isNewer(own, own ? await deployedRelease(here, fetchFn) : null);
  throw new PageProblem(updated ? "updated" : "engineOff");
}

export function askedEngineOrProblem(site, asked, engine) {
  if (site?.engine && !engine) throw new PageProblem("engineVersion", { detail: asked });
  return engine;
}

// The replay is of another engine version than `loaded`: {version} to reload with when the site
// has it, else the problem; null for any other result.
export function otherVersion(result, site, loaded) {
  const version = result?.refused ? result.replayInfo?.engineVersion : undefined;
  if (!version || version === loaded) return null;
  if (engineOf(site, version)) return { version };
  return new PageProblem("engineVersion", { detail: version });
}

// A start whose files did not fit in the browser's storage, else null.
function shortageProblem(error) {
  const bytes = shortageIn(error);
  return bytes === null
    ? null
    : new PageProblem("storageShort", { cause: error, detail: neededSize(bytes) });
}

// A failure ({error, reason, host}) of the game's files: no room for them, or one that cannot be had. Else null.
export function filesProblem(result) {
  const shortage = shortageProblem(result.error);
  if (shortage) return shortage;
  if (!downloadProblem(result)) return null;
  const problem = new PageProblem("downloadFailed", { cause: result.error, detail: result });
  return Object.assign(problem, { host: result.host });
}

export function startProblem(result) {
  if (result?.cannotDraw) return new PageProblem("cannotDraw", { cause: result.cannotDraw });
  if (!result?.error || result.viewer) return null;
  const files = filesProblem(result);
  if (files) return files;
  const phase = result.phases?.at(-1)?.phase;
  const why = `${result.error}`.split("\n")[0].replace(/^Error: /, "");
  return new PageProblem("engineFailed", {
    cause: new Error(why),
    detail: STEPS[phase] ?? "starting",
  });
}
