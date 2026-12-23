// The public rooms by link, nearest first, with continent and estimated ping. Ref: bar-infra
// room-list.mjs. The site answers at most 50 rooms. Rows refresh in place, so a focused Join stays.

import { mapLabel } from "../skirmish/maps.mjs";
import { roomLink } from "./link-lobby.mjs";
import { QUICK, SEATS } from "./quick-match.mjs";

export const LIST_PATH = "/rooms/list";
export const REFRESH_MS = 15_000;

const CONTINENTS = {
  AF: "Africa",
  AN: "Antarctica",
  AS: "Asia",
  EU: "Europe",
  NA: "North America",
  OC: "Oceania",
  SA: "South America",
};

const NOTHING = { rooms: [], quick: [] };
const listOf = (value) => (Array.isArray(value) ? value : []);

// `quick`: the shapes of quick match the site takes, none from a Worker without it. `mode`: only
// such rooms.
export async function fetchList(here, { fetcher = fetch, mode = null } = {}) {
  const url = new URL(LIST_PATH, here);
  if (mode) url.searchParams.set("mode", mode);
  try {
    const answer = await fetcher(url, { cache: "no-store" });
    if (!answer.ok) return NOTHING;
    const { rooms, quick } = await answer.json();
    return { rooms: listOf(rooms), quick: listOf(quick) };
  } catch {
    return NOTHING;
  }
}

const isQuick = (room) => room.mode === QUICK;
const isFull = (room) => isQuick(room) && room.players >= SEATS;

// What a room offers: {link} into it, or {closed}, why there is none.
export function offerOf(room) {
  if (room.playing) return room.watch === true ? { link: "Watch" } : { closed: "In a game" };
  return isFull(room) ? { closed: "Full" } : { link: "Join" };
}
const titleOf = (room) => `${room.host}'s ${isQuick(room) ? "quick match" : "room"}`;

// The list does not count AIs.
export function roomFacts({ map, players, continent, ping }) {
  const people = players === 1 ? "1 person" : `${players} people`;
  const where = CONTINENTS[continent];
  return [
    mapLabel(map),
    people,
    ...(where ? [where] : []),
    ...(Number.isInteger(ping) ? [`ping about ${ping} ms`] : []),
  ].join(" · ");
}

function element(doc, tag, props = {}, children = []) {
  const e = Object.assign(doc.createElement(tag), props);
  e.append(...children);
  return e;
}

function roomRow(doc, room, link, mapOf) {
  const offer = offerOf(room);
  const join = offer.closed
    ? element(doc, "span", { className: "closed", textContent: offer.closed })
    : element(doc, "a", { className: "play-link", href: link, textContent: offer.link });
  return element(doc, "li", {}, [
    ...(mapOf ? [mapOf(room.map)] : []),
    element(doc, "span", { className: "room-title", textContent: titleOf(room) }),
    element(doc, "small", { textContent: roomFacts(room) }),
    join,
  ]);
}

const rowKey = (room) => [titleOf(room), roomFacts(room), JSON.stringify(offerOf(room))].join("\n");

// A room not in `seen` is marked new. Returns the ids shown.
export function syncRows(list, rooms, rowOf, seen = null) {
  const old = new Map([...list.children].map((row) => [row.roomId, row]));
  const rows = rooms.map((room) => {
    const kept = old.get(room.id);
    if (kept && kept.roomKey === rowKey(room)) return kept;
    const row = Object.assign(rowOf(room), { roomId: room.id, roomKey: rowKey(room) });
    if (seen && !seen.has(room.id)) row.className = "new";
    return row;
  });
  const same = rows.length === old.size && rows.every((row, i) => list.children[i] === row);
  if (!same) list.replaceChildren(...rows);
  return new Set(rooms.map((room) => room.id));
}

// `own()`: the id of our own room, left out. `onList`: each answer of the site.
export function mountPublicRooms(section, options) {
  const { here, roomPage = null, own = () => null, fetcher = fetch, mapOf = null } = options;
  const { onList = () => {} } = options;
  const { every = setInterval, stopEvery = clearInterval } = options;
  const doc = section.ownerDocument;
  const list = section.querySelector("ul");
  const none = section.querySelector(".none");
  const rowOf = (room) => roomRow(doc, room, roomLink(here, room.id, roomPage), mapOf);
  let seen = null; // null before the first answer, so nothing is marked new
  const show = (rooms) => {
    const others = rooms.filter((room) => room.id !== own());
    seen = syncRows(list, others, rowOf, seen);
    none.hidden = others.length > 0;
    section.hidden = false;
  };
  const refresh = async () => {
    if (doc.visibilityState === "hidden") return;
    const list = await fetchList(here, { fetcher });
    onList(list);
    show(list.rooms);
  };
  refresh();
  const timer = every(refresh, REFRESH_MS);
  return { refresh, stop: () => stopEvery(timer) };
}
