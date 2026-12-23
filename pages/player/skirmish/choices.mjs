// The skirmish's pre-game choices: from the address, else the device's last ones, else defaults.
// Address: `faction=`, `map=`, `teams=` (a preset like 2v2 or a roster), `enemy=` (a faction),
// `ai=` or `difficulty=` (beginner to expert) for every enemy AI, `scenario=`.
// Address only: `player=AI` (an AI plays your team), `barbthreads=N` (BARb's job threads).

import { remember, settingValue, stored } from "../../shared/settings-store.mjs";
import { DEFAULT_MAP, MAPS } from "./maps.mjs";
import { playableSides, scenarioMap } from "./scenario.mjs";
import { SCENARIO_IDS } from "./scenario-catalog.mjs";
import { FIXED_SETUP } from "./setup.mjs";
import {
  DEFAULT_TEAMS,
  drawnFaction,
  engineAiOf,
  FACTION_CHOICES,
  OPPONENTS,
  parseTeams,
  teamsFromAddress,
  teamsText,
  withScriptTeams,
} from "./teams.mjs";

// Each a Web Worker. 2 is BARb's own floor, and its jobs took about 0.17 ms of CPU a frame on the
// development machine, which two threads carry easily.
export const BARB_JOB_THREADS = 2;

export const SCENARIOS = SCENARIO_IDS;
export const NO_SCENARIO = "none";

export const DEFAULT_CHOICES = Object.freeze({
  faction: FIXED_SETUP.faction.toLowerCase(),
  map: DEFAULT_MAP,
  scenario: NO_SCENARIO,
  teams: DEFAULT_TEAMS,
});

function opponentOfDifficulty(params) {
  const label = params.get("difficulty")?.toLowerCase();
  return OPPONENTS.find((o) => o.label.toLowerCase() === label)?.key ?? null;
}

const SETTINGS = {
  faction: { name: "faction", key: "skirmish-faction", allowed: FACTION_CHOICES },
  map: { name: "map", key: "skirmish-map", allowed: MAPS.map((m) => m.key) },
};
const TEAMS_KEY = "skirmish-teams";

function aiOfAddress(params) {
  return (
    opponentOfDifficulty(params) ?? OPPONENTS.find((o) => o.key === params.get("ai"))?.key ?? null
  );
}

function teamsOf(params, storage) {
  const ai = aiOfAddress(params);
  const enemy = FACTION_CHOICES.find((f) => f === params.get("enemy"));
  const template = { ai: ai ?? DEFAULT_TEAMS[0].ai, faction: enemy ?? DEFAULT_TEAMS[0].faction };
  const slots =
    teamsFromAddress(params.get("teams"), template) ??
    parseTeams(stored(TEAMS_KEY, storage)) ??
    DEFAULT_TEAMS;
  return slots.map((slot) =>
    slot.team === 0 ? slot : { ...slot, ...(ai && { ai }), ...(enemy && { faction: enemy }) },
  );
}

// A scenario is a choice for one game, not remembered.
function scenarioOfAddress(params) {
  const id = params.get("scenario");
  return SCENARIOS.includes(id) ? id : NO_SCENARIO;
}

export function choicesFrom(address, storage) {
  const value = (field) =>
    settingValue(address, { ...SETTINGS[field], fallback: DEFAULT_CHOICES[field] }, storage);
  return {
    faction: value("faction"),
    map: value("map"),
    teams: teamsOf(address, storage),
    scenario: scenarioOfAddress(address),
  };
}

function wholeFrom(text, name) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${name}=${text} is not a whole number from 1`);
  return value;
}

export function addressChoicesFrom(params) {
  const player = params.get("player");
  if (player !== null && !OPPONENTS.some((a) => a.key === player))
    throw new Error(`player=${player} is not one of ${OPPONENTS.map((a) => a.key).join(", ")}`);
  const threads = params.get("barbthreads");
  return {
    playerAi: player,
    jobThreads: threads === null ? BARB_JOB_THREADS : wholeFrom(threads, "barbthreads"),
  };
}

export function rememberChoices(choices, storage) {
  for (const [field, setting] of Object.entries(SETTINGS))
    remember(setting.key, choices[field], storage);
  remember(TEAMS_KEY, teamsText(choices.teams), storage);
}

// `start=1` starts without the setup card, as the checks and "Play again" do.
export const START_PARAM = "start";
export const startsAtOnce = (params) => params.get(START_PARAM) === "1";

const NO_ADDRESS = Object.freeze({ playerAi: null, jobThreads: BARB_JOB_THREADS });

// `scenarios`: the loaded scenario tables by number.
export function setupOf(
  choices,
  random = Math.random,
  { scenarios = {}, address = NO_ADDRESS } = {},
) {
  if (choices.scenario !== NO_SCENARIO) return scenarioSetupOf(choices, scenarios, random);
  const { name, fileName } = MAPS.find((m) => m.key === choices.map);
  const { playerAi, jobThreads } = address;
  const faction = drawnFaction(choices.faction, random);
  return {
    ...FIXED_SETUP,
    map: { name, fileName },
    faction,
    ais: withScriptTeams(choices.teams).map(({ team, ai, faction }) => ({
      ...engineAiOf(ai, jobThreads),
      faction: drawnFaction(faction, random),
      allyTeam: team,
    })),
    ...(playerAi ? { playerAi: engineAiOf(playerAi, jobThreads) } : {}),
  };
}

// The player's choice when the scenario allows it, else a random side of it.
function sideIn(data, choice, random) {
  const sides = playableSides(data);
  const chosen = sides.find((side) => side.toLowerCase() === choice);
  return chosen ?? sides[Math.floor(random() * sides.length)];
}

function scenarioSetupOf(choices, scenarios, random) {
  const data = scenarios[choices.scenario];
  if (!data) throw new Error(`scenario ${choices.scenario} is not loaded`);
  return {
    ...FIXED_SETUP,
    map: scenarioMap(data),
    faction: sideIn(data, choices.faction, random),
    scenario: { id: choices.scenario, data },
  };
}
