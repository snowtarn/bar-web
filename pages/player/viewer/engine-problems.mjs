// The engine page's unhappy starts as PageProblems (player/ui/page-problem.mjs): a device that
// cannot run the engine, a site without one, and a run that ended before anything was drawn.

import { engineOf } from "../../shared/site-engines.mjs";
import { engineMissing, needOf } from "../../ui/engine-support.mjs";
import { STEPS } from "../replay/loading.mjs";
import { PageProblem, triedAnyway } from "../ui/page-problem.mjs";

// None once the visitor chose to try anyway (params: the page's).
export function deviceProblem(device, kind = "engineMissing", arch = undefined, params = null) {
  if (params && triedAnyway(params)) return null;
  const missing = engineMissing(device, arch);
  // the need's key goes in the message, which reports carry
  return missing ? new PageProblem(kind, { detail: missing, cause: needOf(missing) }) : null;
}

// Anything but 404 counts, so the engine's own loader reports any other trouble.
export async function engineThere(manifest, fetchFn = fetch) {
  try {
    return (await fetchFn(manifest, { method: "HEAD" })).status !== 404;
  } catch {
    return true;
  }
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

export function startProblem(result) {
  if (!result?.error || result.viewer) return null;
  const phase = result.phases?.at(-1)?.phase;
  const why = `${result.error}`.split("\n")[0].replace(/^Error: /, "");
  return new PageProblem("engineFailed", {
    cause: new Error(why),
    detail: STEPS[phase] ?? "starting",
  });
}
