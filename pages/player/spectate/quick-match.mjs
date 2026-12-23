// The rules of Quick match: which waiting room a person joins, and which of two waiting rooms
// stays when they meet. Both hosts work it out from the same list, so exactly one of them moves.
// Rooms are those of the site's list. Ref: bar-infra room-list.mjs

import { MAPS } from "../skirmish/maps.mjs";

export const QUICK = "quick";
export const SHAPE = "1v1";
export const SEATS = 2;
// The list's estimate by distance. Above it a game would lag.
const PING_LIMIT_MS = 250;

// Maps made for two that are often played 1v1 on BAR's server and quick to download. The host's
// room is on one of them, and the other player takes the room's map, whatever it is.
export const QUICK_MAPS = [
  "great-divide",
  "avalanche",
  "ravaged-remake",
  "red-comet-remake",
  "comet-catcher",
].map((key) => MAPS.find((map) => map.key === key));

export const drawnMap = (random = Math.random) =>
  QUICK_MAPS[Math.floor(random() * QUICK_MAPS.length)].name;

export const offersQuick = (shapes) => shapes.includes(SHAPE);

const isWaiting = (room) =>
  room.mode === QUICK && room.shape === SHAPE && !room.playing && room.players < SEATS;

const inReach = ({ ping }) => !Number.isFinite(ping) || ping <= PING_LIMIT_MS;

// `skipped`: ids of rooms that did not take us.
const fitting = (rooms, skipped) =>
  rooms.filter((room) => isWaiting(room) && inReach(room) && !skipped.has(room.id));

const byAge = (a, b) => a.since - b.since || (a.id < b.id ? -1 : 1);
const byPing = (a, b) => (a.ping ?? 0) - (b.ping ?? 0);
const sameKindFirst = (kind) => (a, b) => (b.kind === kind) - (a.kind === kind);

// Phones meet phones first, and whoever waited longest is next.
export function roomToJoin(rooms, kind, skipped = new Set()) {
  const sameKind = sameKindFirst(kind);
  return fitting(rooms, skipped).sort((a, b) => sameKind(a, b) || byAge(a, b))[0] ?? null;
}

// The host runs the game, so a computer's room stays before a phone's, then the older one.
export function staying(a, b) {
  if (a.kind !== b.kind) return a.kind === "computer" ? a : b;
  return byAge(a, b) < 0 ? a : b;
}

// The room the host of room `id` on a device of this `kind` moves to, or null to stay. A room the
// list does not show, as when it is full, meets nobody, so its host takes any other room.
export function roomToMoveTo(rooms, { id, kind }, skipped = new Set()) {
  const own = rooms.find((room) => room.id === id);
  if (own && !isWaiting(own)) return null;
  const sameKind = sameKindFirst(kind);
  const [partner] = fitting(rooms, skipped)
    .filter((room) => room !== own)
    .sort((a, b) => sameKind(a, b) || byPing(a, b) || byAge(a, b));
  if (!partner || !own) return partner ?? null;
  return staying(own, partner) === partner ? partner : null;
}
