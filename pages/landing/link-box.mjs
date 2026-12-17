// What a BAR replay link pasted into the search bar offers (docs/site.md).
// Nothing is sent from here: the landing page looks the replay up in the site's indexes.

import { replayId } from "../shared/replay-id.mjs";
import { engineMissing } from "../ui/engine-support.mjs";

// Text holding a replay id is a link to answer, anything else is a search.
export function splitSearch(text) {
  const trimmed = text.trim();
  try {
    replayId(trimmed);
    return { q: "", link: trimmed };
  } catch {
    return { q: trimmed, link: "" };
  }
}

// `engine`: the site's switch (addresses.mjs engineOffered). `mirrored`: the replay's entry in the
// engine index, or null: only a mirrored replay runs here, since its files come from the site's
// data hosts.
export function linkAction(text, entries, device, engine = true, mirrored = null) {
  let id;
  try {
    id = replayId(text);
  } catch (error) {
    return { error: error.message };
  }
  const entry = entries.find((e) => e.id === id && e.enhanced) ?? null;
  if (entry) return { id, entry, offer: ["watch"] };
  if (!engine) return { id, entry: null, offer: ["request"] };
  if (!mirrored?.playable) return { id, entry: null, offer: ["absent", "request"] };
  const missing = engineMissing(device);
  const offer = [missing ? "needs" : "engine", "request"];
  return { id, entry: null, offer, missing, engine: mirrored.engine };
}
