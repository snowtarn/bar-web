// Which packs (data/bundles.mjs) a start fetches, and when: `ahead` before the engine starts,
// `background` while it loads, `later` once the game runs. A file in none of them, or not there
// yet, is fetched alone when the engine opens it (fallback.mjs), so a wrong choice costs time,
// never correctness: the engine waits for the file.

import { PACK_GROUPS, packPath } from "../data/bundles.mjs";
import { poolPath } from "../data/rapid.mjs";
import { hasLegion } from "../skirmish/setup.mjs";

// `engineModels`: the engine gets the models with only what it keeps of them (data/bundles.mjs), and
// the whole ones, which the page draws, come once the game runs. Where the list has them.

// The packs follow what a skirmish opens. Another game (a replay, a scenario, a game on a server)
// may have options that open more, such as scavengers: it fetches all of them, the likely first.
const skirmish = (setup) => ({
  ahead: ["code"],
  background: hasLegion(setup) ? ["models", "legion"] : ["models"],
  later: ["rest"],
  engineModels: true,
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

// For a game that goes on from a snapshot, which carries what it reads first: nothing is fetched
// ahead. What is not stored comes while it runs: `code`, for which the engine would stop, then what
// the renderer draws with.
export const afterResume = ({ ahead, bundles, ...plan }, stored) => ({
  ...plan,
  ahead: ahead.filter((e) => stored.has(e.path)),
  bundles: [],
  code: bundles.length > 0 ? bundles : ahead.filter((e) => !stored.has(e.path)),
});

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
  const planned = {
    ahead: plan.ahead.filter((e) => stored.has(e.path) || !notAhead.has(e.md5)),
    bundles: entries(groups.ahead),
    background: entries(groups.background),
    later: entries(groups.later),
    smaller: list.smaller,
  };
  const models = groups.engineModels ? list.engineModels : null;
  return models ? withEngineModels(planned, together(groups.background, models), stored) : planned;
}

// The engine's own models of the groups `names`.
const together = (names, models) => ({
  packs: names.flatMap((name) => models[name].packs),
  files: Object.assign({}, ...names.map((name) => models[name].files)),
});

// The models' own files, each once.
const modelEntries = (files) => [
  ...new Map(
    Object.values(files).map(({ md5, crc32, size }) => [
      md5,
      { path: poolPath(md5), name: `${md5}.s3o`, stamp: md5, md5, crc32, unpackedSize: size },
    ]),
  ).values(),
];

// The plan with the engine's own models ahead. The packs of whole models that these stand for all
// of wait until the game runs.
function withEngineModels(plan, { packs, files }, stored) {
  const entries = modelEntries(files);
  const lacking = new Set(entries.filter((e) => !stored.has(e.path)).map((e) => e.md5));
  const stoodFor = ({ bundle }) => bundle.members.every(([md5]) => files[md5]);
  return {
    ...plan,
    ahead: [...plan.ahead, ...entries],
    bundles: [...plan.bundles, ...packs.filter(holdsOneOf(lacking)).map(packEntry)],
    background: plan.background.filter((pack) => !stoodFor(pack)),
    later: [...plan.background.filter(stoodFor), ...plan.later],
    engineModels: files,
  };
}
