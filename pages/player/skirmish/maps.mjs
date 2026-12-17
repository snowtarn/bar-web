// The maps on offer in the setup card, smallest archive first. `fileName` is without .sd7, `mb`
// is the archive size in MiB.

import MAP_DATA from "./maps.json" with { type: "json" };

export const MAPS = Object.freeze(MAP_DATA.map(({ startboxesSet: _, ...map }) => map));

// "Pinewood Derby", not "Pinewood_Derby_V1".
export const mapLabel = (name, fallback = name) =>
  MAPS.find((m) => m.name === name)?.label ?? fallback;

export const DEFAULT_MAP = "pinewood";

// Must match tools/replay/src/index/thumbs.ts mapSlug.
export const mapSlug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// `thumbsBase` ends in /.
export const thumbAddress = (thumbsBase, map) => `${thumbsBase}${mapSlug(map.name)}.jpg`;

// One address per thumbnail folder, to be tried in order: dev's host, then production's.
export const thumbAddresses = (thumbs, map) =>
  [thumbs]
    .flat()
    .filter(Boolean)
    .map((base) => thumbAddress(base, map));

// null when the page has no thumbnails or the map is not known yet.
export function loadingPicture(thumbs, game) {
  const name = game.setup?.map?.name ?? game.net?.online?.game?.battle?.map;
  const addresses = name ? thumbAddresses(thumbs, { name }) : [];
  return addresses.length > 0 ? addresses : null;
}
