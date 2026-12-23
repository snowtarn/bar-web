// What the owner of a room may change in it, as BAR's lobby (BYAR-Chobby's liblobby interface.lua
// and gui_battle_room_window.lua) sends it to the room's autohost (SPADS) once it is the room's
// boss: AIs are added, moved between ally teams and removed with the lobby's own ADDBOT,
// UPDATEBOT and REMOVEBOT; a player is moved with "!force <name> team <n>" (SPADS counts ally
// teams from 1); the map with "!map <name>"; an AI's options (BARb's difficulty profile) with
// "!aiProfile <name> <json>", which BAR's SPADS plugin puts in the start script (BYAR-Chobby's
// ai_list_window.lua sends it after the ADDBOT). Nothing is sent that BAR's lobby does not send.

import { battleStatus, roomSide, SIDES } from "./protocol.ts";
import type { Member } from "./room.ts";

// An AI's colour as the lobby takes it, 0xBBGGRR.
export const AI_COLOR = 0x3050ff;
// The most AIs a room takes here (BAR's lobby allows more; a page's game holds 16 teams).
export const MAX_TEAMS = 16;

export type RoomRequest =
  | { kind: "ready" }
  | { kind: "not-ready" }
  | { kind: "start" }
  | { kind: "watch" } // a spectator's: into the room's running game
  | { kind: "add-ai"; ai: string; ally: number; profile?: string }
  | { kind: "set-ai"; name: string; ai?: string; profile?: string; faction?: string } // another AI, profile or faction
  | { kind: "remove-ai"; name: string }
  | { kind: "move-ai"; name: string; ally: number }
  | { kind: "move-player"; name: string; ally: number }
  | { kind: "spectate"; name: string } // a player made a watcher
  | { kind: "map"; map: string };

// What changes the room: requests only its boss may make.
export const OWNER_ONLY: readonly RoomRequest["kind"][] = [
  "add-ai",
  "set-ai",
  "remove-ai",
  "move-ai",
  "move-player",
  "spectate",
  "map",
];

// A lobby line to send, with what it says in the lobby's own words; `quiet`: a command the room's
// chat does not show (room.ts quietly).
export interface LobbyLine {
  command: "ADDBOT" | "UPDATEBOT" | "REMOVEBOT" | "SAYBATTLE";
  args: string;
  quiet?: true;
}

// An AI's battle status: ready, on `team` in `ally`, playing the side `side`.
const aiStatus = (team: number, ally: number, side = 0) =>
  battleStatus({ ready: true, team, ally, player: true, side });

const NAME = /^[A-Za-z0-9_[\]-]{1,20}$/;
// A profile as BARb names them (easy, hard_aggressive, ...).
const PROFILE = /^[a-z0-9_]{1,32}$/;
const ALLY_LIMIT = 16;

function checkAlly(ally: number): void {
  if (!Number.isInteger(ally) || ally < 0 || ally >= ALLY_LIMIT)
    throw new Error(`no such ally team: ${ally}`);
}

// The name of a new AI of kind `ai` beside the room's `members`: the kind and the first free
// number (SimpleAI1, SimpleAI2, ...), as BAR's lobby names them.
export function newAiName(ai: string, members: Member[]): string {
  const taken = new Set(members.map((m) => m.name));
  let n = 1;
  while (taken.has(`${ai}${n}`)) n += 1;
  return `${ai}${n}`;
}

// The lowest team number no player or AI among `members` has.
export function freeTeam(members: Member[]): number {
  const taken = new Set(members.filter((m) => m.team !== undefined).map((m) => m.team));
  let team = 0;
  while (taken.has(team)) team += 1;
  return team;
}

// The lines that carry `request` out in a room with `members` (its AIs: `ais`, the kinds the site's
// engine runs), in order; none for a request of the room's own flow (ready, start, watch). Throws
// what is wrong with a request that cannot be carried out.
export function linesFor(
  request: RoomRequest,
  members: Member[],
  ais: readonly string[],
  sides: readonly string[],
): LobbyLine[] {
  switch (request.kind) {
    case "add-ai":
      return addAi(request, members, ais);
    case "set-ai":
      return setAi(request, members, ais, sides);
    case "remove-ai":
      aiOf(request.name, members);
      return [{ command: "REMOVEBOT", args: request.name }];
    case "move-ai": {
      checkAlly(request.ally);
      const ai = aiOf(request.name, members);
      return [updateBot(ai, { ally: request.ally })];
    }
    case "move-player":
      checkAlly(request.ally);
      playerOf(request.name, members);
      return [{ command: "SAYBATTLE", args: `!force ${request.name} team ${request.ally + 1}` }];
    case "spectate":
      playerOf(request.name, members);
      return [{ command: "SAYBATTLE", args: `!spec ${request.name}` }];
    case "map":
      return [{ command: "SAYBATTLE", args: `!map ${mapName(request.map)}` }];
    default:
      return [];
  }
}

// A new AI on the first free team, then its profile if it has one.
function addAi(
  { ai, ally, profile }: { ai: string; ally: number; profile?: string },
  members: Member[],
  ais: readonly string[],
): LobbyLine[] {
  checkAi(ai, ais);
  checkAlly(ally);
  const team = freeTeam(members);
  if (team >= MAX_TEAMS) throw new Error(`the room is full (${MAX_TEAMS} teams)`);
  const name = newAiName(ai, members);
  const bot: LobbyLine = {
    command: "ADDBOT",
    args: `${name} ${aiStatus(team, ally)} ${AI_COLOR} ${ai}`,
  };
  return [bot, ...profileLines(name, profile)];
}

// An AI made another kind (removed and added again on its team), given a profile, or a faction.
function setAi(
  { name, ai, profile, faction }: { name: string; ai?: string; profile?: string; faction?: string },
  members: Member[],
  ais: readonly string[],
  sides: readonly string[],
): LobbyLine[] {
  const old = aiOf(name, members);
  const side = faction === undefined ? sideOf(old.faction) : roomSide(faction, sides);
  if (ai !== undefined && ai !== old.ai) return replaceAi(old, { ai, profile, side }, members, ais);
  const status = faction === undefined ? [] : [updateBot(old, { side })];
  return [...status, ...profileLines(name, profile)];
}

// `old` replaced by an AI of kind `ai` on its team and ally team, as BAR's lobby can only do it.
function replaceAi(
  old: Member,
  { ai, profile, side }: { ai: string; profile?: string; side: number },
  members: Member[],
  ais: readonly string[],
): LobbyLine[] {
  checkAi(ai, ais);
  const others = members.filter((m) => m !== old);
  const name = newAiName(ai, others);
  const status = aiStatus(old.team ?? freeTeam(others), old.ally ?? 0, side);
  return [
    { command: "REMOVEBOT", args: old.name },
    { command: "ADDBOT", args: `${name} ${status} ${AI_COLOR} ${ai}` },
    ...profileLines(name, profile),
  ];
}

// UPDATEBOT of `ai` with its ally team or side changed, the rest as it is.
function updateBot(ai: Member, change: { ally?: number; side?: number }): LobbyLine {
  const ally = change.ally ?? ai.ally ?? 0;
  const side = change.side ?? sideOf(ai.faction);
  return {
    command: "UPDATEBOT",
    args: `${ai.name} ${aiStatus(ai.team ?? 0, ally, side)} ${AI_COLOR}`,
  };
}

// "!aiProfile" for the AI `name`'s profile (none without one), quiet: its JSON is not for the chat.
function profileLines(name: string, profile: string | undefined): LobbyLine[] {
  if (profile === undefined) return [];
  if (!PROFILE.test(profile)) throw new Error(`not a profile: ${profile}`);
  const options = JSON.stringify({ profile });
  return [{ command: "SAYBATTLE", args: `!aiProfile ${name} ${options}`, quiet: true }];
}

function checkAi(ai: string, ais: readonly string[]): void {
  if (!ais.includes(ai)) throw new Error(`no such AI here: ${ai}`);
}

const sideOf = (faction: string | undefined) => Math.max(0, SIDES.indexOf(faction ?? ""));

function aiOf(name: string, members: Member[]): Member {
  const ai = members.find((m) => m.kind === "ai" && m.name === name);
  if (!ai) throw new Error(`no AI named ${name} in the room`);
  return ai;
}

function playerOf(name: string, members: Member[]): Member {
  if (!NAME.test(name)) throw new Error(`not a name: ${name}`);
  const player = members.find((m) => m.kind === "player" && m.name === name);
  if (!player) throw new Error(`no player named ${name} in the room`);
  return player;
}

// A map's name as "!map" takes it: one line, printable.
function mapName(map: string): string {
  const name = map.trim();
  if (name === "" || name.length > 100 || /[\r\n\t]/.test(name))
    throw new Error("not a map's name");
  return name;
}
