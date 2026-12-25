// Which packs (data/bundles.mjs) a start fetches, and when: `ahead` before the engine starts,
// `background` while it loads, `later` once the game runs. A file in none of them, or not there
// yet, is fetched alone when the engine opens it (fallback.mjs), so a wrong choice costs time,
// never correctness: the engine waits for the file.

import { PACK_GROUPS, packPath } from "../data/bundles.mjs";
import { hasLegion } from "../skirmish/setup.mjs";

// The packs follow what a skirmish opens. Another game (a replay, a scenario, a game on a server)
// may have options that open more, such as scavengers: it fetches all of them, the likely first.
const skirmish = (setup) => ({
  ahead: ["code"],
  background: hasLegion(setup) ? ["models", "legion"] : ["models"],
  later: ["rest"],
});
const ANY_GAME = {
  ahead: ["code", "rest"],
  background: ["models", "legion", "others"],
  later: [],
};

// For an engine that cannot ask for a missing file.
export const ALL_AHEAD = { ahead: PACK_GROUPS, background: [], later: [] };

// setup: a skirmish's (skirmish/setup.mjs) or {game, map} alone.
export const packGroupsFor = (setup) => (setup.ais && !setup.scenario ? skirmish(setup) : ANY_GAME);

const packEntry = ({ sha256, size, packed, members }) => ({
  path: packPath(sha256),
  stamp: sha256,
  size,
  packed,
  bundle: { sha256, members },
});

const holdsOneOf = (md5s) => (pack) => pack.members.some(([md5]) => md5s.has(md5));

// The plan (replay-content.mjs lazyEntries) by the packs of `list`. `ahead` keeps the files that
// the packs ahead bring, and those that no pack has.
export function planWithPacks(list, plan, stored, groups) {
  const packsOf = (names) => names.flatMap((name) => list[name]);
  const lacking = new Set(
    [...plan.ahead, ...plan.background].filter((e) => !stored.has(e.path)).map((e) => e.md5),
  );
  const entries = (names) => packsOf(names).filter(holdsOneOf(lacking)).map(packEntry);
  const notAhead = new Set(
    packsOf([...groups.background, ...groups.later]).flatMap((p) => p.members.map(([md5]) => md5)),
  );
  return {
    ahead: plan.ahead.filter((e) => stored.has(e.path) || !notAhead.has(e.md5)),
    bundles: entries(groups.ahead),
    background: entries(groups.background),
    later: entries(groups.later),
    smaller: list.smaller,
  };
}
