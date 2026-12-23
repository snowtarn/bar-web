// View counts for "Most watched" and the cards, read once per load from site.json's usage.views
// (docs/telemetry.md). Without it, or when it fails, the page shows no counts.

import { allowedOrNull, ownOrigin } from "../shared/own-address.mjs";
import { isReplayId } from "../shared/replay-id.mjs";

export function viewsAddress(site, here) {
  return allowedOrNull(site?.usage?.views, here, { origins: ownOrigin(here), what: "views" });
}

// Invalid pairs are left out. A body that is not the counts object gives null.
export function parseCounts(body) {
  const counts = body?.counts;
  if (typeof counts !== "object" || counts === null || Array.isArray(counts)) return null;
  const valid = Object.entries(counts).filter(
    ([id, n]) => isReplayId(id) && Number.isSafeInteger(n) && n > 0,
  );
  return new Map(valid);
}

export async function readViews(site, here, fetchFn = globalThis.fetch) {
  const address = viewsAddress(site, here);
  if (address === null) return null;
  try {
    // As the page's preload asks (site/site-hints.ts), or the browser asks twice: Safari goes by
    // the mode, Chrome by the credentials. The address is on the page's own origin, so the answer
    // can be read.
    const response = await fetchFn(address, { credentials: "include", mode: "no-cors" });
    return response.ok ? parseCounts(await response.json()) : null;
  } catch {
    return null;
  }
}

// "1 view", "999 views", "1.2k views", "12k views", "1.5M views".
export function viewsLabel(n) {
  if (n === 1) return "1 view";
  if (n < 1000) return `${n} views`;
  if (n < 1_000_000) return `${short(n / 1000)}k views`;
  return `${short(n / 1_000_000)}M views`;
}

// Rounded down, so "1.2k" is at least 1,200.
function short(value) {
  return value < 10 ? String(Math.floor(value * 10) / 10) : String(Math.floor(value));
}

export function compareWatched(counts, fallback) {
  return (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || fallback(a, b);
}

// For counts that arrive after the cards were drawn.
export function addViewCounts(list, counts) {
  for (const card of list.querySelectorAll(".card")) {
    const facts = card.querySelector(".facts");
    const watched = counts.get(card.dataset.id);
    if (!facts || !watched || facts.querySelector(".views")) continue;
    const label = document.createElement("span");
    label.className = "views";
    label.textContent = viewsLabel(watched);
    facts.append(label);
  }
}
