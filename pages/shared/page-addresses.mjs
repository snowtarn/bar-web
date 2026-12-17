// The addresses of the site's pages and of the published data, as one page links another
// (docs/site.md, "Between the landing page and the player"). A page is where site.json names it,
// else where the repository has it under /pages/. Parameters: list=, watch=, engine=,
// engine-index=, engine-list= (docs/interface-guide.md, "Addresses"). Without one, the other
// data sources' files of that kind come after the site's.

import { contentFallbacks, otherSources } from "./data-sources.mjs";
import { AddressRefused, allowedAddress, allowedOrigins, ownOrigin } from "./own-address.mjs";

const IN_THE_REPOSITORY = {
  watch: "/pages/player/watch/index.html",
  engine: "/pages/player/viewer/index.html",
  skirmish: "/pages/player/skirmish/index.html",
  online: "/pages/player/spectate/index.html",
  room: "/pages/player/spectate/room.html",
  games: "/pages/player/spectate/games.html",
  home: "/pages/landing/index.html",
};

/** The page `name` (watch, engine, skirmish, online, room, games, home) of the site configured by `site`, from the page at `here`. */
export function pageAddress(site, name, here) {
  const configured = name === "home" ? site?.home : site?.pages?.[name];
  return new URL(configured ?? IN_THE_REPOSITORY[name], here).href;
}

// Throws an AddressRefused for a parameter the site's address rule (own-address.mjs) refuses.
export function pagesOf(params, here, site = {}) {
  const data = new URL(site.data ?? "/", here);
  const origins = allowedOrigins(here, site);
  const at = (value, fallback, base = here, rule = {}) =>
    allowedAddress(params.get(value) ?? fallback, base, { origins, what: `${value}=`, ...rule });
  const page = { origins: ownOrigin(here) };
  const engineIndex = at("engine-index", site.engine?.index ?? "replays/engine.json", data, {
    shape: "json",
  });
  const list = at("list", "replays/list.json", data, { shape: "json" });
  const engineList = at("engine-list", "engine-list.json", engineIndex, { shape: "json" });
  // the same file of each other data source, unless a parameter names the first one's
  const others = (path, name) =>
    params.has(name)
      ? []
      : otherSources(site).map((source) =>
          allowedAddress(path, source, { origins, shape: "json", what: "fallbackData" }),
        );
  return {
    origins,
    list,
    lists: [list, ...others("replays/list.json", "list")],
    watch: at("watch", pageAddress(site, "watch", here), here, page),
    engine: at("engine", pageAddress(site, "engine", here), here, page),
    content: new URL("content/", data).href,
    contentFallbacks: contentFallbacks(site),
    engineIndex,
    engineIndexes: [engineIndex, ...others("replays/engine.json", "engine-index")],
    engineList,
    engineLists: [
      engineList,
      ...(params.has("engine-list") ? [] : others("replays/engine-list.json", "engine-index")),
    ],
  };
}

// A built site's page takes the id as the end of its path (/replays/watch/<id>). A page that is
// a file (the repository's, on a development server) cannot, and takes replay=<id>.
function pageFor(page, id) {
  const url = new URL(page);
  if (url.pathname.endsWith(".html")) url.searchParams.set("replay", id);
  else url.pathname = `${url.pathname.replace(/\/$/, "")}/${id}`;
  return url.href;
}

// Also the replay's share link.
export const watchHref = (id, pages) => pageFor(pages.watch, id);

// A mirrored replay comes from the site's content store and engine index, so nothing is asked
// of BAR's servers. Any other (`mirrored: false`) asks BAR's replay API by replay=<id>, which only
// a development server's policy allows.
// `engine`: the replay's engine version, where known.
export function engineHref(id, pages, { mirrored = true, engine } = {}) {
  const url = new URL(mirrored ? pageFor(pages.engine, id) : pages.engine);
  if (!mirrored) url.searchParams.set("replay", id);
  if (engine) url.searchParams.set("engine", engine);
  return url.href;
}

// Relative to the list's head, which sits in replays/ with every entry's files.
export function fromIndex(path, pages, shape = "any") {
  return allowedAddress(path, pages.list, {
    origins: pages.origins,
    shape,
    what: "an index entry",
  });
}

// Each address an entry names, with the shape its use expects.
const ADDRESSES = { rec: "directory", details: "any", thumb: "any", minimap: "any" };

// `base` is the list or details file the entry came from: a source's entries name their files
// relative to their own list.
export function entryAt(entry, base) {
  const whole = { ...entry };
  for (const key of Object.keys(ADDRESSES))
    if (typeof entry[key] === "string") whole[key] = new URL(entry[key], base).href;
  return whole;
}

export function addressesAllowed(entry, pages) {
  try {
    for (const [key, shape] of Object.entries(ADDRESSES))
      if (entry[key] !== undefined) fromIndex(entry[key], pages, shape);
    return true;
  } catch (error) {
    if (error instanceof AddressRefused) return false;
    throw error;
  }
}
