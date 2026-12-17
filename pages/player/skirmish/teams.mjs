// The AIs on offer and a game's roster of AI slots. Ally team 0 is the player's. As text a roster
// reads "0:simpleai:armada,1:barb-hard:random".

import { FACTIONS } from "./setup.mjs";

// Ref: BYAR-Chobby singleplayerQuickSkirmish.lua
export const OPPONENTS = Object.freeze([
  { key: "simpleai", label: "Beginner", note: "SimpleAI", ai: "SimpleAI" },
  { key: "barb-easy", label: "Easy", note: "BARb", ai: "BARb", profile: "easy" },
  { key: "barb-medium", label: "Medium", note: "BARb", ai: "BARb", profile: "medium" },
  { key: "barb-hard", label: "Hard", note: "BARb", ai: "BARb", profile: "hard" },
  { key: "barb-expert", label: "Expert", note: "BARb", ai: "BARb", profile: "hard_aggressive" },
]);

export const RANDOM = "random";
export const FACTION_CHOICES = Object.freeze([...FACTIONS.map((f) => f.toLowerCase()), RANDOM]);

export const factionLabel = (choice) => choice[0].toUpperCase() + choice.slice(1);

export function drawnFaction(choice, random) {
  const faction = FACTIONS.find((f) => f.toLowerCase() === choice.toLowerCase());
  return faction ?? FACTIONS[Math.floor(random() * FACTIONS.length)];
}

export function engineAiOf(key, jobThreads) {
  const opponent = OPPONENTS.find((o) => o.key === key);
  if (!opponent) throw new Error(`no AI ${key} here`);
  const { ai, profile } = opponent;
  if (ai !== "BARb") return { ai };
  return { ai, profile, ...(jobThreads ? { jobThreads } : {}) };
}

// An 8v8 with the player.
export const MAX_AIS = 15;
// The largest arrangement of boxes has 4 teams.
export const MAX_TEAM = 3;

// The AIs' teams, 0 is the player's.
export const TEAM_PRESETS = Object.freeze([
  { key: "1v1", label: "1v1", teams: [1] },
  { key: "2v2", label: "2v2", teams: [0, 1, 1] },
  { key: "1v3", label: "1v3", teams: [1, 1, 1] },
  { key: "8v8", label: "8v8", teams: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1] },
  { key: "ffa", label: "FFA", teams: [1, 2, 3] },
]);

export function presetSlots(key, template) {
  const { teams } = TEAM_PRESETS.find((p) => p.key === key);
  return teams.map((team) => ({ team, ai: template.ai, faction: template.faction }));
}

export const DEFAULT_TEAMS = Object.freeze([{ team: 1, ai: "simpleai", faction: "cortex" }]);

// The script needs ally teams numbered without gaps.
function normalizedTeams(slots) {
  const used = [...new Set(slots.map((s) => s.team).filter((t) => t !== 0))].sort((a, b) => a - b);
  return slots.map((s) => (s.team === 0 ? 0 : used.indexOf(s.team) + 1));
}

export const withScriptTeams = (slots) =>
  normalizedTeams(slots).map((team, i) => ({ ...slots[i], team }));

const slotText = ({ team, ai, faction }) => `${team}:${ai}:${faction}`;
export const teamsText = (slots) => slots.map(slotText).join(",");

function slotOf(text) {
  const [team, ai, faction, ...rest] = text.split(":");
  const slot = { team: Number(team), ai, faction };
  const valid =
    rest.length === 0 &&
    /^\d$/.test(team) &&
    slot.team <= MAX_TEAM &&
    OPPONENTS.some((o) => o.key === ai) &&
    FACTION_CHOICES.includes(faction);
  return valid ? slot : null;
}

export function parseTeams(text) {
  if (!text) return null;
  const slots = text.split(",").map(slotOf);
  if (slots.length > MAX_AIS || slots.includes(null)) return null;
  return slots;
}

// A preset's key or a roster.
export function teamsFromAddress(text, template) {
  if (TEAM_PRESETS.some((p) => p.key === text)) return presetSlots(text, template);
  return parseTeams(text);
}
