// What a BAR replay link pasted into the search bar offers (docs/site.md).
// Nothing is sent from here: the engine page looks the replay up itself.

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

// `engine`: the site's switch (addresses.mjs engineOffered).
export function linkAction(text, entries, device, engine = true) {
  let id;
  try {
    id = replayId(text);
  } catch (error) {
    return { error: error.message };
  }
  const entry = entries.find((e) => e.id === id && e.enhanced) ?? null;
  if (entry) return { id, entry, offer: ["watch"] };
  if (!engine) return { id, entry: null, offer: ["request"] };
  const missing = engineMissing(device);
  return { id, entry: null, offer: [missing ? "needs" : "engine", "request"], missing };
}
