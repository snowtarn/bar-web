// The watch page's addresses (rec, minimap, content stores), found from the replay id its own
// address names (/replays/watch/<id>, or replay=<id> on a development server). Shared with the early fetch.

import { markedUnpublished } from "../../shared/conversions.mjs";
import { storesFor } from "../../shared/data-sources.mjs";
import { fromIndex, pagesOf } from "../../shared/page-addresses.mjs";
import { replayIdInPath } from "../../shared/replay-id.mjs";
import { findConverted, findRecorded, withoutFirstSource } from "../../shared/replay-lookup.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { PageProblem, refusalProblem } from "../ui/page-problem.mjs";

export function pageReplayId(here) {
  const url = new URL(here);
  const param = url.searchParams.get("replay");
  return replayIdInPath(url.pathname) ?? (/^[0-9a-f]{32}$/.test(param ?? "") ? param : null);
}

export function linkAddresses(entry, pages) {
  const rec = fromIndex(entry.rec, pages, "directory");
  const [content, ...fallbacks] = storesFor(rec, [
    pages.content,
    ...(pages.contentFallbacks ?? []),
  ]);
  return {
    rec,
    content,
    fallbacks,
    minimap: entry.minimap ? fromIndex(entry.minimap, pages) : null,
    // for the loading screen and the end card
    details: { fileName: entry.fileName, players: entry.players, out: entry.out },
  };
}

// A replay the site's Worker marked as not published is not asked of the site's own data host:
// that would leave a 404 at its edge for the moment the replay is ready (replay-lookup.mjs).
async function resolved(here, fetchFn) {
  const all = pagesOf(new URLSearchParams(), here, await readSite(here, fetchFn));
  const pages = markedUnpublished() ? withoutFirstSource(all) : all;
  const id = pageReplayId(here);
  const entry = id ? await findRecorded(id, pages, fetchFn) : null;
  if (!entry) throw new PageProblem("missing");
  return linkAddresses(entry, pages);
}

// Address -> its one reading, on the global object: the early fetch's script and the page's are bundled apart.
const READ = Symbol.for("bar-web.link-addresses");
globalThis[READ] ??= new Map();
const read = globalThis[READ];

export function readLinkAddresses(here, fetchFn = fetch) {
  const once = fetchFn === globalThis.fetch;
  if (once && read.has(here)) return read.get(here);
  const answer = resolved(here, fetchFn).catch((error) => {
    throw refusalProblem(error);
  });
  if (once) read.set(here, answer);
  return answer;
}

/** The addresses of a replay the site's Worker has just called ready. */
export async function readReadyAddresses(here, fetchFn = fetch) {
  const pages = pagesOf(new URLSearchParams(), here, await readSite(here, fetchFn));
  const entry = await findConverted(pageReplayId(here), pages, { state: "ready" }, fetchFn);
  if (!entry) throw new PageProblem("missing");
  return linkAddresses(entry, pages);
}
