// The Events panel's lists from the events file (data/replay-events.mjs), as plain values: what
// each tab shows, for everyone or for one player, up to the moment shown.
//
// An item: {key, kind, frame, known, place, team, metal, ...}. `frame` is when it began, where a
// tap goes. `known` is when it was over: without spoilers it is not told before.

import { COMMANDER } from "../../data/replay-events.mjs";

export const TABS = [
  ["highlights", "Highlights"],
  ["losses", "Losses"],
  ["built", "Built"],
  ["given", "Given"],
  ["flown", "Transports"],
  ["players", "Players"],
];

// What is a highlight, in metal.
const LOSS_METAL = 3000;
const BUILT_METAL = 7000;
const GIFT_METAL = 2000;
const FIGHT_METAL = 3000;
const FIGHTS = 8; // the dearest ones of the game
const GREAT_FIRSTS = new Set(["tier3-unit", "tier3-factory", "nuke"]); // every player's
const GAME_FIRSTS = ["tier2-factory", "fusion"]; // only the game's first

const SHARE_METAL = 300; // a player's part in a fight that is worth a row

const PAGE = 100; // rows before and after the moment shown

const placeOf = (x, z) => (typeof x === "number" && typeof z === "number" ? { x, z } : null);

function unitOf([name, shown, metal, kind, tier]) {
  return { name, shown, metal, commander: kind === COMMANDER, tier };
}

const sum = (shares, field) => shares.reduce((total, share) => total + share[field], 0);

function fightItem([first, last, x, z, teams]) {
  const shares = teams.map(([team, units, metal]) => ({ team, units, metal }));
  return {
    ...{ kind: "fight", frame: first, known: last, place: placeOf(x, z), shares },
    ...{ units: sum(shares, "units"), metal: sum(shares, "metal") },
  };
}

// An item from each list's row; `unit` finds a unit by its number in the file's table.
const ITEMS = {
  fights: fightItem,
  lost: ([frame, team, u, x, z, by, byUnit], unit) => ({
    ...{ kind: "lost", frame, team, unit: unit(u), place: placeOf(x, z) },
    ...{ by: by ?? null, byUnit: unit(byUnit), metal: unit(u).metal },
  }),
  built: ([frame, team, u, x, z, first = null], unit) => ({
    ...{ kind: "built", frame, team, unit: unit(u), place: placeOf(x, z) },
    ...{ first, metal: unit(u).metal },
  }),
  given: ([frame, team, to, x, z, units, metal, u], unit) => ({
    ...{ kind: "given", frame, team, to, place: placeOf(x, z), units, metal, unit: unit(u) },
  }),
  flown: ([frame, team, u, units, by, x, z, dropped = null], unit) => ({
    ...{ kind: "flown", frame, known: dropped ?? frame, team, unit: unit(u), units },
    ...{ by: unit(by), place: placeOf(x, z), dropped, metal: unit(u).metal * units },
  }),
  out: ([frame, team]) => ({ kind: "out", frame, team, place: null, metal: 0 }),
};

const inOrder = (items) => items.sort((a, b) => a.frame - b.frame);

function itemsOf(events) {
  const units = events.units.map(unitOf);
  const unit = (number) => units[number] ?? null;
  const entries = Object.entries(ITEMS).map(([list, make]) => [
    list,
    events[list].map((row, i) => {
      const item = make(row, unit);
      return { key: `${item.kind}:${i}`, known: item.frame, ...item };
    }),
  ]);
  return Object.fromEntries(entries);
}

function dearestFights(fights) {
  const dear = fights.filter((f) => f.metal >= FIGHT_METAL);
  return dear.sort((a, b) => b.metal - a.metal).slice(0, FIGHTS);
}

function greatBuilds(built) {
  const gameFirsts = GAME_FIRSTS.map((first) => built.find((b) => b.first === first));
  return built.filter(
    (b) => GREAT_FIRSTS.has(b.first) || b.metal >= BUILT_METAL || gameFirsts.includes(b),
  );
}

function highlights({ lost, fights, built, given, flown, out }) {
  return [
    ...lost.filter((l) => l.unit.commander || l.metal >= LOSS_METAL),
    ...dearestFights(fights),
    ...greatBuilds(built),
    ...given.filter((g) => g.unit?.commander || g.metal >= GIFT_METAL),
    ...flown.filter((f) => f.unit.commander),
    ...out,
  ];
}

/** Every tab's items in order of time, by the tab's name. */
export function eventLists(events) {
  const items = itemsOf(events);
  return {
    highlights: inOrder(highlights(items)),
    losses: inOrder([...items.lost, ...items.fights]),
    built: inOrder(items.built),
    given: inOrder(items.given),
    flown: inOrder(items.flown),
  };
}

const takesPart = (item, team) => item.team === team || item.to === team || item.by === team;

// A fight as one player saw it: their own losses.
function shareOf(fight, team) {
  const share = fight.shares.find((s) => s.team === team && s.metal >= SHARE_METAL);
  return share ? [{ ...fight, key: `${fight.key}:${team}`, ...share, shares: [share] }] : [];
}

/** The items `team` has a part in; null for everyone's. */
export function itemsFor(items, team) {
  if (team === null) return items;
  return items.flatMap((item) => {
    if (item.kind === "fight") return shareOf(item, team);
    return takesPart(item, team) ? [item] : [];
  });
}

/** What may be told at `frame`: everything, or only what is over. */
export const toldAt = (items, frame, { future }) =>
  future ? items : items.filter((item) => item.known <= frame);

/** The index of the latest item that began by `frame`, -1 before the first. */
export const latestAt = (items, frame) => items.findLastIndex((item) => item.frame <= frame);

/**
 * The part of a long list that is drawn, `{from, to}`: a page either side of the moment shown
 * (`now`, an index) and the further pages asked for.
 */
export function drawnPart(length, now, { earlier = 0, later = 0 } = {}) {
  const from = Math.max(0, now + 1 - PAGE * (1 + earlier));
  return { from, to: Math.min(length, now + 1 + PAGE * (1 + later)) };
}

/** Each team's numbers at `frame`: [{team, metal, damage, killed, lost}]. */
export function numbersAt({ frames, teams }, frame) {
  const at = frames.findLastIndex((f) => f <= frame);
  const value = (series) => (at < 0 ? 0 : series[at]);
  return teams.map(({ team, metal, damage, killed, lost }) => ({
    team,
    metal: value(metal),
    damage: value(damage),
    killed: value(killed),
    lost: value(lost),
  }));
}
