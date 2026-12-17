// The orders of the paged replay list (docs/pipeline.md). Must match the uploader's
// (tools/replay/src/index/list.ts). The id breaks ties so every order is total. Pages hold the
// natural direction and are read backwards for the reverse.

const DAY_S = 86_400;
export const HALF_LIFE_DAYS = 7; // "best" halves the interest every this many days of age
// Below every real "best" key: replays without an interest score, newest first among them.
export const NO_INTEREST = -1e9;

const secondsOf = (iso) => {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(ms) ? ms / 1000 : 0;
};

export const playedAt = (entry) => secondsOf(entry.date);
// Falls back to the game's time for an index built outside the bucket.
export const uploadedAt = (entry) => secondsOf(entry.uploaded ?? entry.date);
export const playerCount = (entry) => (entry.teams ?? []).flat().length;

// "Best" without the clock (tools/replay/src/index/rank.ts bestScore): halving interest per
// half-life of age orders like log2(interest) plus played time in half-lives, which is stable.
// Rounded so two JS engines' last bits do not matter.
export function bestKey(entry) {
  const interest = entry.interest ?? 0;
  if (!(interest > 0)) return NO_INTEREST;
  const key = Math.log2(interest) + playedAt(entry) / (HALF_LIFE_DAYS * DAY_S);
  return Math.round(key * 1e6) / 1e6;
}

const desc = (value) => ({ value, desc: true });
const asc = (value) => ({ value, desc: false });

export const ORDERS = {
  best: [desc(bestKey), desc(playedAt)],
  uploaded: [desc(uploadedAt)],
  played: [desc(playedAt)],
  duration: [desc((e) => e.durationS ?? 0)],
  players: [desc(playerCount), desc(playedAt)],
  action: [desc((e) => e.measures?.dpm ?? 0)],
  map: [asc((e) => e.map ?? ""), desc(playedAt)],
};

export const ORDER_NAMES = Object.keys(ORDERS);

// Numbers by value, strings by code unit (the same everywhere, unlike a locale's order).
export function compareValues(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareIn(order) {
  const fields = ORDERS[order];
  return (a, b) => {
    for (const { value, desc } of fields) {
      const c = compareValues(value(a), value(b));
      if (c !== 0) return desc ? -c : c;
    }
    return compareValues(a.id, b.id);
  };
}

// What the head keeps of each page's first entry.
export const primaryOf = (order, entry) => ORDERS[order][0].value(entry);

export function comparePrimary(order, a, b) {
  const c = compareValues(a, b);
  return ORDERS[order][0].desc ? -c : c;
}

export const searchTextOf = (entry) =>
  [entry.map ?? "", ...(entry.teams ?? []).flat()].join("\n").toLowerCase();
