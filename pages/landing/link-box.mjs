// What a BAR replay link pasted into the search bar offers (docs/site.md).
// Nothing is sent from here: the landing page looks the replay up in the site's indexes.

import { replayId } from "../shared/replay-id.mjs";
import { engineMissing } from "../ui/engine-support.mjs";
import { usableEntries } from "./entries.mjs";

const NO_REPLAY = "This link names no replay. Copy the link of one replay and paste it here.";

// https://site/page, www.site or site.com/page: no map or player is called that.
const ADDRESS = /^(https?:\/\/|www\.)|^[\w-]+(\.[\w-]+)+\//i;

function idIn(text) {
  try {
    return replayId(text);
  } catch {
    return null;
  }
}

// Text holding a replay id, or any address, is a link to answer, anything else is a search.
export function splitSearch(text) {
  const trimmed = text.trim();
  const isLink = idIn(trimmed) !== null || ADDRESS.test(trimmed);
  return isLink ? { q: "", link: trimmed } : { q: trimmed, link: "" };
}

// The search bar's text and the search as the page starts: the address's link, else what the visitor
// typed while the page still loaded, else the address's search.
export function searchAtStart(link, q, typed) {
  if (link !== null) return { text: link, q };
  return typed.trim() ? { text: typed, q: splitSearch(typed).q } : { text: q, q };
}

// The list entry of a recorded replay (shared/replay-lookup.mjs), checked as the list's are. Null
// when its details file carries none that is usable.
export function listedEntry(found, pages) {
  return usableEntries([found.listed], pages, found.from)[0] ?? null;
}

// `mirrored`: the replay's entry in the engine index, or null: only a mirrored replay runs here,
// since its files come from the site's data hosts. `ask`: the way to a recording where the site
// converts replays on demand: "convert", "converting" for one that is on its way and "failed" for
// one that cannot be. Null elsewhere.
export function linkAction(text, entries, device, { mirrored = null, ask = null } = {}) {
  const id = idIn(text);
  if (id === null) return { error: NO_REPLAY };
  const entry = entries.find((e) => e.id === id && e.enhanced) ?? null;
  if (entry) return { id, entry, offer: ["watch"] };
  const asks = ask ? [ask] : [];
  if (!mirrored?.playable) return { id, entry: null, offer: ["absent", ...asks] };
  const missing = engineMissing(device);
  return { id, entry: null, offer: ["engine", ...asks], missing, engine: mirrored.engine };
}
