// A skirmish's setup, which the start script is made from.
//
// @typedef {"Armada" | "Cortex" | "Legion"} Faction
// @typedef {"SimpleAI" | "BARb"} AiName   BARb only in the engine build that links it
// @typedef {"easy" | "medium" | "hard" | "hard_aggressive"} BarbProfile
// @typedef {{ai: AiName, profile?: BarbProfile, jobThreads?: number}} AiPlayer
// @typedef {{name: string, fileName: string}} MapChoice   fileName without .sd7
// @typedef {AiPlayer & {faction: Faction, allyTeam: number}} AiSlot   ally team 0 is the player's
// @typedef {{id: string, data: object}} ScenarioChoice
// @typedef {{game: string, map: MapChoice, faction: Faction, ais: AiSlot[],
//            playerAi?: AiPlayer, startDelay: number, playerName: string,
//            scenario?: ScenarioChoice}} SkirmishSetup
//          The player is team 0, ais[i] team i + 1. With playerAi an AI plays the player's team
//          and the player watches. A scenario brings its own script, so ais, playerAi and
//          startDelay go unused.

import { PINNED_GAME } from "../data/pinned-game.mjs";
import {
  arrangementOf,
  hasBoxesFor,
  outlineOf,
  startBoxesModoption,
  startRectEntries,
} from "./map-startboxes.mjs";
import { playableSides, scenarioScript } from "./scenario.mjs";

export const FACTIONS = ["Armada", "Cortex", "Legion"];

// Legion units exist only with experimentallegionfaction set, and then the game loads their models
// too, more than those of the two others together: a game without Legion leaves it off, as BAR does.
// A room (a setup with `friends`) always has it on.
// Ref: game modoptions.lua, gamedata/unitdefs.lua
export const hasLegion = ({ faction, ais = [], friends }) =>
  friends !== undefined || [faction, ...ais.map((ai) => ai.faction)].includes("Legion");

// Draft mode would refuse every start position until the lobby's draft widgets report, and the
// page has none. Ref: game_draft_spawn_order.lua
const modoptionsOf = (setup) => ({
  experimentallegionfaction: hasLegion(setup) ? 1 : 0,
  draft_mode: "disabled",
});
// Half of BAR's 2000 units per team, to keep the 32-bit build within 4 GB. Ref: EngineOptions.lua
export const WASM32_MAX_UNITS = 1000;
export const AIS = ["SimpleAI", "BARb"];
// Ref: BYAR-Chobby aiCustomData.lua customProfiles.BARb, less "dev"
export const BARB_PROFILES = ["easy", "medium", "hard", "hard_aggressive"];
const MAX_JOB_THREADS = 8; // BARb's scheduler cap
// A map's boxes limit it further.
export const MAX_ALLY_TEAMS = 8;

// For the engine's in-process server, any free port.
export const HOST_PORT = 28452;

export const FIXED_SETUP = Object.freeze({
  game: PINNED_GAME,
  map: Object.freeze({ name: "Pinewood_Derby_V1", fileName: "pinewood_derby_v1" }),
  faction: "Armada",
  ais: Object.freeze([Object.freeze({ ai: "SimpleAI", faction: "Cortex", allyTeam: 1 })]),
  startDelay: 0,
  playerName: "Player",
});

const SAFE_VALUE = /^[^;\r\n{}[\]]+$/;
// The engine looks up a spaced name with "_" for the space, finds no player and makes us a
// spectator.
const spaced = (name) => typeof name === "string" && name.includes(" ");

function aiProblems(who, player) {
  const problems = [];
  if (!AIS.includes(player.ai)) problems.push(`${who}AI: "${player.ai}"`);
  if (player.profile !== undefined && !BARB_PROFILES.includes(player.profile))
    problems.push(`${who}profile: "${player.profile}"`);
  const threads = player.jobThreads;
  if (
    threads !== undefined &&
    !(Number.isInteger(threads) && threads >= 1 && threads <= MAX_JOB_THREADS)
  )
    problems.push(`${who}job threads: ${threads}`);
  return problems;
}

function textProblems(setup) {
  const problems = [];
  const text = (name, value) => {
    if (typeof value !== "string" || !SAFE_VALUE.test(value)) problems.push(`${name}: "${value}"`);
  };
  text("game", setup.game);
  text("map name", setup.map?.name);
  text("player name", setup.playerName);
  if (spaced(setup.playerName)) problems.push(`player name has a space: "${setup.playerName}"`);
  if (setup.maxUnits !== undefined && !(Number.isInteger(setup.maxUnits) && setup.maxUnits >= 1))
    problems.push(`unit limit: ${setup.maxUnits}`);
  return problems;
}

function scenarioProblems(setup) {
  if (playableSides(setup.scenario.data).includes(setup.faction)) return [];
  return [`faction: "${setup.faction}" is not a side of scenario ${setup.scenario.id}`];
}

// A hole is an ally team number nobody has.
function teamSizes({ ais, friends = [] }) {
  const sizes = [1];
  for (const { allyTeam } of [...ais, ...friends]) sizes[allyTeam] = (sizes[allyTeam] ?? 0) + 1;
  return Array.from(sizes, (size) => size ?? 0);
}

// As fractions of the map. The engine knows only bounding rectangles, so the page draws and
// tests polygon boxes by these.
export function startOutlines(setup) {
  if (setup.scenario) return null;
  return outlinesFor(setup.map.name, teamSizes(setup).length);
}

// The same for a friend's game in a room by link.
export function battleOutlines(battle) {
  if (!battle?.map || !Number.isInteger(battle.allyTeams)) return null;
  return outlinesFor(battle.map, battle.allyTeams);
}

function outlinesFor(mapName, allyTeams) {
  const arrangement = arrangementOf(mapName, allyTeams);
  if (!arrangement) return null;
  return arrangement.boxes.map((box) => outlineOf(box).map(([x, z]) => [x / 200, z / 200]));
}

function slotProblems(setup) {
  const problems = [];
  setup.ais.forEach((slot, i) => {
    const who = `AI ${i + 1}'s `;
    if (!FACTIONS.includes(slot.faction)) problems.push(`${who}faction: "${slot.faction}"`);
    if (!Number.isInteger(slot.allyTeam) || slot.allyTeam < 0 || slot.allyTeam >= MAX_ALLY_TEAMS)
      problems.push(`${who}ally team: ${slot.allyTeam}`);
    problems.push(...aiProblems(who, slot));
  });
  return problems;
}

function teamProblems(setup) {
  const sizes = teamSizes(setup);
  if (sizes.includes(0)) return ["ally teams are not numbered from 0 without gaps"];
  if (hasBoxesFor(setup.map.name, sizes.length)) return [];
  return [`${setup.map.name} has no start boxes for ${sizes.length} ally teams`];
}

function friendProblems(setup) {
  const problems = [];
  const names = new Set([setup.playerName]);
  (setup.friends ?? []).forEach((friend, i) => {
    const who = `friend ${i + 1}'s `;
    for (const field of ["name", "password"])
      if (typeof friend[field] !== "string" || !SAFE_VALUE.test(friend[field]))
        problems.push(`${who}${field}: "${friend[field]}"`);
    if (spaced(friend.name)) problems.push(`${who}name has a space: "${friend.name}"`);
    if (names.has(friend.name)) problems.push(`${who}name is taken: "${friend.name}"`);
    names.add(friend.name);
    if (!FACTIONS.includes(friend.faction)) problems.push(`${who}faction: "${friend.faction}"`);
    if (
      !Number.isInteger(friend.allyTeam) ||
      friend.allyTeam < 0 ||
      friend.allyTeam >= MAX_ALLY_TEAMS
    )
      problems.push(`${who}ally team: ${friend.allyTeam}`);
  });
  return problems;
}

function skirmishProblems(setup) {
  const problems = [];
  if (!FACTIONS.includes(setup.faction)) problems.push(`faction: "${setup.faction}"`);
  if (!Array.isArray(setup.ais)) return [...problems, "no AI list"];
  if (setup.ais.length === 0 && (setup.friends ?? []).length === 0)
    return [...problems, "no AI to play"];
  problems.push(...slotProblems(setup), ...friendProblems(setup));
  if (setup.playerAi) problems.push(...aiProblems("player's ", setup.playerAi));
  if (!Number.isInteger(setup.startDelay) || setup.startDelay < 0)
    problems.push(`start delay: ${setup.startDelay}`);
  return problems.length > 0 ? problems : teamProblems(setup);
}

const problemsOf = (setup) => [
  ...textProblems(setup),
  ...(setup.scenario ? scenarioProblems(setup) : skirmishProblems(setup)),
];

export function checkedSetup(setup) {
  const problems = problemsOf(setup);
  if (problems.length > 0) throw new Error(`not a skirmish setup: ${problems.join(", ")}`);
  return setup;
}

const section = (name, entries) =>
  `\t[${name}]\n\t{\n${entries.map((e) => `\t\t${e};\n`).join("")}\t}\n`;

function scenarioStart({ scenario, game, faction, playerName, maxUnits }) {
  return scenarioScript(scenario.data, { game, side: faction, playerName, maxUnits });
}

const scenarioUsesBarb = ({ data }) => /shortname\s*=\s*"?BARb\b/i.test(data.startscript);

export const needsBarb = (setup) =>
  setup.scenario
    ? scenarioUsesBarb(setup.scenario)
    : [...(setup.ais ?? []), setup.playerAi].some((p) => p?.ai === "BARb");

function aiOptions({ ai, profile, jobThreads }) {
  if (ai !== "BARb") return [];
  return [
    ...(profile ? [`profile=${profile}`] : []),
    ...(jobThreads ? [`job_threads=${jobThreads}`] : []),
  ];
}

function aiSection(name, team, player, label) {
  const entries = [`team=${team}`, "host=0", `shortname=${player.ai}`, `name=${label}`];
  if (player.ai === "BARb") entries.push("version=stable");
  const options = aiOptions(player);
  const nested = options.length === 0 ? "" : section("options", options).replace(/^(?=.)/gm, "\t");
  return section(name, entries).replace(/\t}\n$/, `${nested}\t}\n`);
}

function aiSections({ ais, playerAi, playerName }) {
  const sections = ais.map((slot, i) => aiSection(`ai${i}`, i + 1, slot, `${slot.ai} ${i + 1}`));
  if (playerAi)
    sections.push(aiSection(`ai${ais.length}`, 0, playerAi, `${playerAi.ai} for ${playerName}`));
  return sections.join("");
}

function allyTeamSections(arrangement, count) {
  return Array.from({ length: count }, (_, n) =>
    section(`allyteam${n}`, [
      "numallies=0",
      ...(arrangement ? startRectEntries(arrangement.boxes[n]) : []),
    ]),
  ).join("");
}

// Friends' teams come after the AIs' and are led by their own players.
function teamSections({ faction, ais, friends = [] }) {
  const teams = [
    { faction, allyTeam: 0, leader: 0 },
    ...ais.map((ai) => ({ ...ai, leader: 0 })),
    ...friends.map((friend, k) => ({ ...friend, leader: k + 1 })),
  ];
  return teams
    .map(({ allyTeam, faction: side, leader }, n) =>
      section(`team${n}`, [`allyteam=${allyTeam}`, `teamleader=${leader}`, `side=${side}`]),
    )
    .join("");
}

function friendSections({ ais, friends = [] }) {
  return friends
    .map((friend, k) =>
      section(`player${k + 1}`, [
        `team=${ais.length + 1 + k}`,
        `name=${friend.name}`,
        `password=${friend.password}`,
        "spectator=0",
      ]),
    )
    .join("");
}

function modoptionEntries(arrangement, setup) {
  const { maxUnits } = setup;
  const options = Object.entries(modoptionsOf(setup)).map(([key, value]) => `${key}=${value}`);
  if (maxUnits) options.push(`maxunits=${maxUnits}`);
  if (arrangement) options.push(`mapmetadata_startboxes_set=${startBoxesModoption(arrangement)}`);
  return options;
}

// startpostype 2 as BAR's lobby uses: everyone places their start in their ally team's box.
export function startScriptOf(setup) {
  if (setup.scenario) return scenarioStart(checkedSetup(setup));
  const { game, map, ais, playerAi, startDelay, playerName, friends = [] } = checkedSetup(setup);
  const allyTeams = teamSizes(setup).length;
  const arrangement = arrangementOf(map.name, allyTeams);
  return `[game]
{
${allyTeamSections(arrangement, allyTeams)}${teamSections(setup)}${section("player0", [
  "team=0",
  `name=${playerName}`,
  `spectator=${playerAi ? 1 : 0}`,
])}${friendSections(setup)}${aiSections(setup)}${section("modoptions", modoptionEntries(arrangement, setup))}\tgametype=${game};
\tmapname=${map.name};
\tishost=1;
\thostip=127.0.0.1;
\thostport=${HOST_PORT};
\tmyplayername=${playerName};
\tnumplayers=${friends.length + 1};
\tnumteams=${ais.length + friends.length + 1};
\tnumallyteams=${allyTeams};
\tstartpostype=2;
\tGameStartDelay=${startDelay};
}
`;
}

export const PLAYER_TEAM = 0;
export const PLAYER_ALLY_TEAM = 0;
