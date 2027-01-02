// The game that the page around chose: a map, the players and the AI's difficulty, by the names of
// the skirmish page's address (skirmish/choices.mjs).

import { choicesFrom, NO_SCENARIO, START_PARAM, setupOf } from "../skirmish/choices.mjs";
import { DEFAULT_MAP, MAPS } from "../skirmish/maps.mjs";
import { checkedSetup } from "../skirmish/setup.mjs";
import { OPPONENTS, TEAM_PRESETS, teamsText } from "../skirmish/teams.mjs";

export const MAP_NAMES = MAPS.map((map) => map.key);
export const PLAYERS = TEAM_PRESETS.map((preset) => preset.key);
export const DIFFICULTIES = OPPONENTS.map((opponent) => opponent.label.toLowerCase());

const PARAMS = { map: "map", players: "teams", difficulty: "difficulty" };
const KNOWN = { map: MAP_NAMES, players: PLAYERS, difficulty: DIFFICULTIES };

/** The choice as the skirmish page's address parameters. */
export function paramsOf(open) {
  const named = Object.entries(PARAMS).filter(([field]) => (open[field] ?? null) !== null);
  return new URLSearchParams(named.map(([field, param]) => [param, open[field]]));
}

// Without what the visitor chose on an earlier visit.
export const choicesOf = (open) => choicesFrom(paramsOf(open), null);

function unplayable(open) {
  try {
    checkedSetup(setupOf(choicesOf(open)));
    return null;
  } catch (error) {
    return error.message;
  }
}

/** Why the game cannot be played as chosen, or null. */
export function choiceProblem(open) {
  for (const [field, known] of Object.entries(KNOWN))
    if ((open[field] ?? null) !== null && !known.includes(open[field]))
      return `${field}: "${open[field]}" is not known`;
  return unplayable(open);
}

/** The chosen game in words, null where nothing is chosen. */
export function choiceText(open) {
  if (paramsOf(open).size === 0) return null;
  const { label } = MAPS.find((map) => map.key === (open.map ?? DEFAULT_MAP));
  const players = TEAM_PRESETS.find((preset) => preset.key === (open.players ?? "1v1")).label;
  const difficulty = open.difficulty ?? DIFFICULTIES[0];
  return `${players} on ${label}, ${difficulty} AI`;
}

/** This page's address for the same game again, at once. */
export function againAddress(pathname, { map, faction, teams, scenario }) {
  const params = new URLSearchParams({ [START_PARAM]: "1", map, faction, teams: teamsText(teams) });
  if (scenario !== NO_SCENARIO) params.set("scenario", scenario);
  return `${pathname}?${params}`;
}

// Measured for a first visit with the first map, of which a start needs some parts alone. Any other
// map comes whole.
const FIRST_GAME_MB = 100;

export function downloadMb({ map }) {
  if ((map ?? DEFAULT_MAP) === DEFAULT_MAP) return FIRST_GAME_MB;
  return Math.ceil((FIRST_GAME_MB + MAPS.find((m) => m.key === map).mb) / 10) * 10;
}
