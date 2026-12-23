// The Spring lobby protocol as BAR's Teiserver speaks it: one command per line, words separated
// by spaces, the last fields of some commands separated by tabs. Only what logging in, listing
// battles and joining one as spectator need.

import { md5 } from "./md5.ts";

export interface Line {
  command: string;
  args: string;
}

export interface Battle {
  id: number;
  founder: string;
  ip: string;
  port: number;
  maxPlayers: number;
  passworded: boolean;
  engineName: string;
  engineVersion: string;
  mapName: string;
  title: string;
  gameName: string;
}

export interface BattleInfo {
  id: number;
  spectatorCount: number;
  locked: boolean;
  mapName: string;
}

export interface ClientStatus {
  user: string;
  inGame: boolean;
  away: boolean;
  rank: number; // 1 to 8, as BAR's lobby counts (the status's rank bits plus one)
  admin: boolean;
  bot: boolean;
}

export function parseLine(line: string): Line {
  const trimmed = line.replace(/\r$/, "");
  const space = trimmed.indexOf(" ");
  if (space < 0) return { command: trimmed, args: "" };
  return { command: trimmed.slice(0, space), args: trimmed.slice(space + 1) };
}

// The first `count` space-separated words, then the rest of the line unsplit.
export function splitWords(args: string, count: number): string[] {
  const words: string[] = [];
  let rest = args;
  for (let i = 0; i < count; i++) {
    const match = /^\s*(\S+)\s?/.exec(rest);
    if (!match) throw new Error(`expected ${count} words in "${args}"`);
    words.push(match[1]);
    rest = rest.slice(match[0].length);
  }
  words.push(rest);
  return words;
}

// BATTLEOPENED id type natType founder ip port maxPlayers passworded rank mapHash
//   engineName\tengineVersion\tmap\ttitle\tgameName[\tchannel]
export function parseBattleOpened(args: string): Battle {
  const [id, , , founder, ip, port, maxPlayers, passworded, , , tail] = splitWords(args, 10);
  const [engineName, engineVersion, mapName, title, gameName] = tail.split("\t");
  return {
    id: Number(id),
    founder,
    ip,
    port: Number(port),
    maxPlayers: Number(maxPlayers),
    passworded: passworded !== "0",
    engineName: engineName ?? "",
    engineVersion: engineVersion ?? "",
    mapName: mapName ?? "",
    title: title ?? "",
    gameName: gameName ?? "",
  };
}

// UPDATEBATTLEINFO id spectatorCount locked mapHash mapName
export function parseUpdateBattleInfo(args: string): BattleInfo {
  const [id, spectatorCount, locked, , mapName] = splitWords(args, 4);
  return {
    id: Number(id),
    spectatorCount: Number(spectatorCount),
    locked: locked === "1",
    mapName,
  };
}

// CLIENTSTATUS user status: bit 0 in game, bit 1 away, bits 2-4 rank, bit 5 admin, bit 6 bot.
export function parseClientStatus(args: string): ClientStatus {
  const [user, status] = splitWords(args, 2);
  const bits = Number(status);
  return {
    user,
    inGame: (bits & 1) === 1,
    away: (bits & 2) === 2,
    rank: ((bits >> 2) & 7) + 1,
    admin: (bits & 32) === 32,
    bot: (bits & 64) === 64,
  };
}

// JOINEDBATTLE id user [scriptPassword], LEFTBATTLE id user
export function parseBattleUser(args: string): { id: number; user: string } {
  const [id, user] = splitWords(args, 2);
  return { id: Number(id), user };
}

// base64(MD5(password)), as LOGIN carries it (and as good as the password for this protocol).
export function passwordHash(password: string): string {
  const digest = md5(new TextEncoder().encode(password));
  return btoa(String.fromCharCode(...digest));
}

// LOGIN user md5 cpu localIP lobbyName\tclientId\tcompatFlags, with the password's hash
// (passwordHash). The client ID is two hashes that stay the same for one installation (Chobby
// hashes the machine; Teiserver refuses "0 0"); "b" (battle join requests) and "sp" (script
// passwords) are the flags Chobby sends.
export function loginCommand(
  user: string,
  hash: string,
  lobbyName: string,
  clientId: string,
): string {
  return `LOGIN ${user} ${hash} 0 * ${lobbyName}\t${clientId}\tb sp`;
}

// A line for the logs: a login with its password hash and a join with its passwords replaced.
export function redact(command: string): string {
  if (command.startsWith("JOINBATTLE ")) {
    const [battle] = splitWords(command.slice("JOINBATTLE ".length), 1);
    return `JOINBATTLE ${battle} <password> <script password>`;
  }
  if (!command.startsWith("LOGIN ")) return command;
  const [user] = splitWords(command.slice("LOGIN ".length), 1);
  return `LOGIN ${user} <hash>`;
}

// A battle status (MYBATTLESTATUS, ADDBOT): bit 1 ready, bits 2-5 team, bits 6-9 ally team,
// bit 10 player (0: spectator), bits 22-23 sync (1: has the game and the map), bits 24-27 side
// (the game's faction by number: SIDES).
export interface BattleStatus {
  ready: boolean;
  team: number;
  ally: number;
  player: boolean;
  side?: number;
}

export function battleStatus(status: BattleStatus): string {
  const bits =
    (status.ready ? 1 << 1 : 0) |
    ((status.team & 15) << 2) |
    ((status.ally & 15) << 6) |
    (status.player ? 1 << 10 : 0) |
    (1 << 22) |
    (((status.side ?? 0) & 15) << 24);
  return String(bits);
}

// MYBATTLESTATUS for a spectator: not ready, team 0, ally 0, mode 0 (spectator), synced.
export const SPECTATOR_STATUS = battleStatus({ ready: false, team: 0, ally: 0, player: false });

// CLIENTBATTLESTATUS user status color: the status as a number.
export function parseClientBattleStatus(args: string): { user: string; status: number } {
  const [user, status] = splitWords(args, 2);
  return { user, status: Number(status) };
}

// A status with the ready bit set (the server clears it when it moves a player).
export function withReady(status: number): string {
  return String(status | (1 << 1));
}

// A status with the ready bit cleared.
export function withoutReady(status: number): string {
  return String(status & ~(1 << 1));
}

// What a battle status number says of a user: ready, team, ally team, and player (not spectator).
// Team and ally team have a low nibble (bits 2-5, 6-9) and a high one (bits 18-21, 28-31).
export function readStatus(status: number): {
  ready: boolean;
  team: number;
  ally: number;
  player: boolean;
  side: number;
} {
  return {
    ready: (status & (1 << 1)) !== 0,
    team: (((status >>> 18) & 15) << 4) | ((status >> 2) & 15),
    ally: (((status >>> 28) & 15) << 4) | ((status >> 6) & 15),
    player: (status & (1 << 10)) !== 0,
    side: (status >>> 24) & 15,
  };
}

// BAR's factions by side number. Legion plays only where the room's game enables it.
export const SIDES = ["Armada", "Cortex", "Legion"];

export const roomSides = (legion: boolean): string[] => (legion ? SIDES : SIDES.slice(0, 2));

// The script tag of the game option that enables Legion, "1" when on (BAR's modoptions.lua). The
// server writes tag names in lower case.
export const LEGION_TAG = "game/modoptions/experimentallegionfaction";

// SETSCRIPTTAGS key=value, tab separated.
export function parseScriptTags(args: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const tag of args.split("\t")) {
    const at = tag.indexOf("=");
    if (at > 0) tags.set(tag.slice(0, at).toLowerCase(), tag.slice(at + 1));
  }
  return tags;
}

// The side number of one of the room's factions `sides`; throws for another.
export function roomSide(faction: string, sides: readonly string[]): number {
  const side = sides.indexOf(faction);
  if (side < 0) throw new Error(`no faction ${faction} here`);
  return side;
}

const TEAM_BITS = (15 << 2) | (15 << 18);
const ALLY_BITS = (15 << 6) | (15 << 28);
const SIDE_BITS = 15 << 24;

// A status with some of its parts replaced (the others, the sync bits among them, kept).
export function changeStatus(
  status: number,
  change: { ready?: boolean; team?: number; ally?: number; player?: boolean; side?: number },
): number {
  let bits = status;
  if (change.ready !== undefined) bits = change.ready ? bits | (1 << 1) : bits & ~(1 << 1);
  if (change.player !== undefined) bits = change.player ? bits | (1 << 10) : bits & ~(1 << 10);
  if (change.team !== undefined) bits = (bits & ~TEAM_BITS) | teamBits(change.team);
  if (change.ally !== undefined) bits = (bits & ~ALLY_BITS) | allyBits(change.ally);
  if (change.side !== undefined) bits = (bits & ~SIDE_BITS) | ((change.side & 15) << 24);
  return bits >>> 0;
}

const teamBits = (team: number) => ((team & 15) << 2) | (((team >> 4) & 15) << 18);
const allyBits = (ally: number) => ((ally & 15) << 6) | (((ally >> 4) & 15) << 28);

// SAIDPRIVATE user message, SAIDBATTLE user message, SAIDBATTLEEX user message: the message
// keeps its spaces; a line without one is the user alone.
export function parseSaid(args: string): { user: string; message: string } {
  const space = args.indexOf(" ");
  if (space < 0) return { user: args, message: "" };
  return { user: args.slice(0, space), message: args.slice(space + 1) };
}

// ADDUSER name country: the name and the country's code (two letters, "??" when unknown).
export function parseUser(args: string): { name: string; country: string } {
  const [name, rest] = splitWords(args, 1);
  return { name, country: rest.split(" ")[0] || "??" };
}

export interface PrivateInstance {
  instance: string; // the instance's lobby name, the founder of its battle
  password?: string; // only in the answer that starts it
}

// A cluster manager's answer to "!privatehost" (BYAR-Chobby's battle_list_window.lua reads the
// same two forms).
export function privateHostAnswer(message: string): PrivateInstance | undefined {
  const started =
    /^Starting a new private instance in .*? cluster \(name=(.+?), password=(.+?)\)/.exec(message);
  if (started) return { instance: started[1], password: started[2] };
  const existing = /^There is already a private host created for you: (\S+)/.exec(message);
  return existing ? { instance: existing[1] } : undefined;
}

// A cluster manager's lobby name in a region (BYAR-Chobby: Host[EU1], Host[US2], ...).
export function isClusterManager(user: string, region: string): boolean {
  return new RegExp(`^Host\\[${region}\\d+\\]$`).test(user);
}

// A random whole number below 2^30.
function random30(): number {
  return (crypto.getRandomValues(new Uint32Array(1))[0] as number) >>> 2;
}

export function newScriptPassword(): string {
  return `${random30()}${random30()}`;
}

// A client ID for an installation that has none: 32 and 16 random hex digits, the shape BAR's
// lobby clients send (kept by the caller, so that it stays the same).
export function newClientId(): string {
  const hex = (bytes: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  return `${hex(16)} ${hex(8)}`;
}

// The client's start script for a battle's game server: the engine gets everything else from
// the server.
export function startScript(
  battle: Pick<Battle, "ip" | "port">,
  playerName: string,
  scriptPassword: string,
): string {
  return [
    "[GAME]",
    "{",
    `\tHostIP=${battle.ip};`,
    `\tHostPort=${battle.port};`,
    "\tSourcePort=0;",
    "\tIsHost=0;",
    `\tMyPlayerName=${playerName};`,
    `\tMyPasswd=${scriptPassword};`,
    "}",
    "",
  ].join("\n");
}
