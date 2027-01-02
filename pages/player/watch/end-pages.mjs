// The site's pages that the end card (parts/end) leads to: All replays, Play this map.

import { pageAddress } from "../../shared/page-addresses.mjs";
import { readSite } from "../../shared/site-config.mjs";
import { MAPS } from "../skirmish/maps.mjs";
import { homeAddress } from "../ui/home-link.mjs";

export function playThisMap(play, mapFile) {
  const file = String(mapFile ?? "").toLowerCase();
  const map = MAPS.find((m) => m.fileName.toLowerCase() === file);
  if (!play || !map) return null;
  const url = new URL(play);
  url.searchParams.set("map", map.key);
  return url.href;
}

/** As {label, href}, those that the site has. */
export async function endPages(mapFile, here, fetchFn = fetch) {
  const site = await readSite(here, fetchFn);
  return [
    { label: "All replays", href: homeAddress(site, here) },
    { label: "Play this map", href: playThisMap(pageAddress(site, "skirmish", here), mapFile) },
  ].filter(({ href }) => href);
}
