// The watch page's addresses (rec, minimap, content stores), found from the replay id its own
// address names (/replays/watch/<id>, or replay=<id> on a development server). Shared with the early fetch.

import { fromIndex, pagesOf } from "../../shared/page-addresses.mjs";
import { replayIdInPath } from "../../shared/replay-id.mjs";
import { findRecorded } from "../../shared/replay-lookup.mjs";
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
    details: { fileName: entry.fileName, players: entry.players }, // for the loading screen
  };
}

export function storesFor(rec, stores) {
  const holds = (store) => rec.startsWith(new URL("../", store).href);
  return [...stores.filter(holds), ...stores.filter((store) => !holds(store))];
}

async function resolved(here, fetchFn) {
  const pages = pagesOf(new URLSearchParams(), here, await readSite(here, fetchFn));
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
