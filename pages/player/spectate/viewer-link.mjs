// Links from the lobby page to the viewer or the skirmish page. The page's other parameters go
// along, so the viewer opens as the page was asked to. net=parent: the game is handed over by the
// framing page (handover.mjs).

import { pageAddress } from "../../shared/page-addresses.mjs";

const GAME_ONLY = ["pick", "frames", "play", "ai", "net"];
// the lobby page's own, not the game's
const ONLINE_ONLY = ["relay", "connection", "room"];

export function onlinePages(here, site) {
  const at = (name) => pageAddress(site, name, here);
  return { online: at("online"), engine: at("engine"), skirmish: at("skirmish") };
}

function withParams(page, here, set, drop = []) {
  const url = new URL(page);
  const params = new URLSearchParams(new URL(here).search);
  for (const key of [...GAME_ONLY, ...ONLINE_ONLY, ...drop]) params.delete(key);
  for (const [key, value] of Object.entries(set)) params.set(key, String(value));
  url.search = params.toString();
  return url.href;
}

export function withEngine(address, engine) {
  if (!engine) return address;
  const url = new URL(address);
  url.searchParams.set("engine", engine);
  return url.href;
}

export function framedViewerAddress(here, pages) {
  const luaui = new URL(here).searchParams.get("luaui") ?? "barui";
  return withParams(pages.engine, here, { net: "parent", luaui });
}

// No `ai` for a room joined as a player.
export function framedSkirmishAddress(here, pages, { ai }) {
  return withParams(pages.skirmish, here, { net: "parent", play: 1, ...(ai ? { ai } : {}) }, [
    "luaui",
  ]);
}

// room=host: the setup and the room's socket come from the framing page (link-page.mjs).
export function framedHostAddress(here, pages) {
  return withParams(pages.skirmish, here, { room: "host" }, ["luaui"]);
}
