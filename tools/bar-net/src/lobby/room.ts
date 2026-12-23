// The battle room we are in, as BAR's lobby shows it: who is in it (users with their battle
// status, and the AIs added to it) and what is said in it (SAIDBATTLE; SAIDBATTLEEX for the
// autohost's own lines and "/me" actions). Kept from the server's lines by the session while we
// are in a battle; a new join starts it again. The autohost's BarManager lines (the room's state
// as JSON, for BAR's lobby to read) are not chat and are left out, as BAR's lobby does; so are its
// answers to "!aiProfile", which give an AI's profile (BARb's difficulty).

import type { People, Person, Skill } from "./people.ts";
import {
  LEGION_TAG,
  type Line,
  parseBattleUser,
  parseClientBattleStatus,
  parseSaid,
  parseScriptTags,
  readStatus,
  roomSides,
  SIDES,
} from "./protocol.ts";
import { parseVoteChoice, parseVoteLine, type Vote, type VoteEnd, Votes } from "./votes.ts";

// What the room keeps of its chat (BAR's lobby keeps more; a page shows the last few).
export const KEPT_LINES = 200;
// The longest message we send (Teiserver cuts longer ones).
export const MAX_MESSAGE = 1000;

export interface ChatLine {
  n: number; // its number in the room, from 1
  user: string;
  text: string;
  ex: boolean; // SAIDBATTLEEX: an action or the autohost's own line
  host: boolean; // said by the room's autohost (its founder)
  quiet?: true; // a command we sent ourselves (quietly), not shown in the room's chat
}

export interface Member {
  name: string;
  kind: "host" | "player" | "spectator" | "ai";
  team?: number; // players and AIs: the team (player slot) number
  ally?: number; // players and AIs: the ally team they play in
  faction?: string; // players and AIs: their side's name (SIDES)
  ready?: boolean; // players
  country?: string; // users: two letters, "??" when unknown
  rank?: number; // users: 1 to 8
  skill?: Skill; // users the autohost gave a skill
  away?: boolean;
  inGame?: boolean;
  boss?: boolean; // the autohost made them the room's boss
  ai?: string; // AIs: the AI's short name (SimpleAI, BARb)
  profile?: string; // AIs: the options' profile the autohost said it set (BARb's difficulty)
}

// A start box, as the lobby sends it (ADDSTARTRECT): 0 to 200 over the map's width and height.
export interface StartRect {
  ally: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// What the autohost's "* BarManager|{"BattleStateChanged": {...}}" lines say of the room.
export type HostState = Record<string, string>;

interface BotLine {
  id: number;
  name: string;
  status: number;
  ai?: string;
}

interface Bot {
  status: number;
  ai?: string;
}

// ADDBOT battle name owner status color ai: the bot's name, status and AI (its short name, without
// the "|version" BAR's lobby may add).
function parseAddBot(args: string): BotLine {
  const [id, name, , status, , ai = ""] = args.split(" ");
  return { id: Number(id), name, status: Number(status), ai: ai.split("|")[0] || undefined };
}

// UPDATEBOT battle name status color (no owner): the bot's name and new status.
function parseUpdateBot(args: string): BotLine {
  const [id, name, status] = args.split(" ");
  return { id: Number(id), name, status: Number(status) };
}

// "* BarManager|{...}": the autohost's state for BAR's lobby.
const MANAGER = /^\* BarManager\|(.*)$/;
const isManagerState = (text: string) => MANAGER.test(text);

// The autohost's answer to "!aiProfile <bot> <json>" (BAR's SPADS plugin barmanager.py): "* AI
// <bot> options are set to {'profile': 'hard'}", the options as Python prints a dict.
const AI_OPTIONS = /^\* AI (\S+) options are set to (\{.*\})$/;
const PROFILE = /'profile': '([^']*)'/;

// The bot and its profile an autohost's line says were set, or undefined for any other line.
export function parseAiOptions(text: string): { name: string; profile?: string } | undefined {
  const match = AI_OPTIONS.exec(text);
  if (!match) return undefined;
  const profile = PROFILE.exec(match[2])?.[1];
  return { name: match[1], ...(profile ? { profile } : {}) };
}

// The room's settings a BattleStateChanged line gives (locked, teamSize, nbTeams, boss, ...).
export function managerSettings(text: string): HostState {
  const json = MANAGER.exec(text)?.[1] ?? "";
  try {
    const changed = (JSON.parse(json) as { BattleStateChanged?: Record<string, unknown> })
      .BattleStateChanged;
    const entries = Object.entries(changed ?? {}).map(([key, value]) => [key, scalar(value)]);
    return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
  } catch {
    return {};
  }
}

const scalar = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : undefined;

// ADDSTARTRECT allyno left top right bottom.
export function parseStartRect(args: string): StartRect | undefined {
  const [ally, left, top, right, bottom] = args.trim().split(/\s+/).map(Number);
  const numbers = [ally, left, top, right, bottom];
  return numbers.length === 5 && numbers.every(Number.isFinite)
    ? { ally, left, top, right, bottom }
    : undefined;
}

// A message the user typed, as one line for SAYBATTLE: trimmed, capped; throws when empty.
export function chatMessage(text: string): string {
  const line = text.replace(/[\r\n\t]+/g, " ").trim();
  if (line === "") throw new Error("nothing to say");
  return line.slice(0, MAX_MESSAGE);
}

export class Room {
  readonly battle: number;
  readonly host: string;
  readonly #me: string;
  readonly #people: People;
  readonly #status = new Map<string, number>();
  readonly #bots = new Map<string, Bot>();
  readonly #profiles = new Map<string, string>();
  readonly #rects = new Map<number, StartRect>();
  readonly #votes = new Votes();
  readonly #lines: ChatLine[] = [];
  readonly #quiet: string[] = []; // our own lines to come that the chat does not show
  #settings: HostState = {};
  #legion = false;
  #said = 0;

  constructor(battle: number, host: string, people: People, me = "") {
    this.battle = battle;
    this.host = host;
    this.#people = people;
    this.#me = me;
  }

  // Applies one server line about this room (the session passes those of its battle and the
  // statuses and messages that concern it).
  apply(line: Line, now = Date.now()): void {
    if (line.command === "CLIENTBATTLESTATUS") {
      const { user, status } = parseClientBattleStatus(line.args);
      this.#status.set(user, status);
    } else if (line.command === "LEFTBATTLE") {
      this.#status.delete(parseBattleUser(line.args).user);
    } else if (line.command === "ADDBOT" || line.command === "UPDATEBOT") {
      const bot = (line.command === "ADDBOT" ? parseAddBot : parseUpdateBot)(line.args);
      if (bot.id === this.battle) this.#setBot(bot);
    } else if (line.command === "REMOVEBOT") {
      const [id, name] = line.args.split(" ");
      if (Number(id) === this.battle) this.#removeBot(name);
    } else if (line.command === "ADDSTARTRECT") {
      const rect = parseStartRect(line.args);
      if (rect) this.#rects.set(rect.ally, rect);
    } else if (line.command === "REMOVESTARTRECT") {
      this.#rects.delete(Number(line.args.trim()));
    } else if (line.command === "SETSCRIPTTAGS") {
      const legion = parseScriptTags(line.args).get(LEGION_TAG);
      if (legion !== undefined) this.#legion = legion === "1";
    } else if (line.command === "REMOVESCRIPTTAGS") {
      if (line.args.toLowerCase().split(" ").includes(LEGION_TAG)) this.#legion = false;
    } else if (line.command === "SAIDBATTLE" || line.command === "SAIDBATTLEEX") {
      const { user, message } = parseSaid(line.args);
      this.#heard({ user, text: message }, line.command === "SAIDBATTLEEX", now);
    }
  }

  // Who is in the room: its host, the users the lobby lists in it and those the server gave a
  // battle status in it (Teiserver lists a room's users only by their statuses), and its AIs.
  members(users: string[]): Member[] {
    const names = new Set([...users, ...this.#status.keys()]);
    names.delete(this.host);
    const bosses = new Set((this.#settings.boss ?? "").split(",").filter(Boolean));
    const people = [...names].map((name) => this.#member(name, bosses.has(name)));
    const ais = [...this.#bots].map(([name, bot]) => this.#ai(name, bot));
    return [{ name: this.host, kind: "host" }, ...people, ...ais];
  }

  // The factions a player or AI may take here.
  sides(): string[] {
    return roomSides(this.#legion);
  }

  // The start boxes the autohost set, by ally team.
  startRects(): StartRect[] {
    return [...this.#rects.values()].sort((a, b) => a.ally - b.ally);
  }

  // The room's settings as the autohost last said them (locked, teamSize, nbTeams, ...).
  settings(): HostState {
    return { ...this.#settings };
  }

  // The vote that runs now, and how the last one ended.
  vote(): Vote | undefined {
    return this.#votes.current();
  }

  lastVote(): VoteEnd | undefined {
    return this.#votes.last();
  }

  // Our battle status in this room, if the server gave one.
  statusOf(name: string): number | undefined {
    return this.#status.get(name);
  }

  // The lowest team number no player or AI of the room has.
  freeTeam(): number {
    const taken = new Set(
      [...this.#status.values(), ...[...this.#bots.values()].map((b) => b.status)].map(
        (s) => readStatus(s).team,
      ),
    );
    let team = 0;
    while (taken.has(team)) team += 1;
    return team;
  }

  // Our own line `text`, when it comes, is a command of ours the room's chat does not show.
  quietly(text: string): void {
    this.#quiet.push(text);
  }

  // The lines numbered after `since`.
  linesSince(since: number): ChatLine[] {
    return this.#lines.filter((line) => line.n > since);
  }

  said(): number {
    return this.#said;
  }

  // An ADDBOT keeps its AI; an UPDATEBOT (which does not name it) the one it had.
  #setBot({ name, status, ai }: BotLine): void {
    const kind = ai ?? this.#bots.get(name)?.ai;
    this.#bots.set(name, { status, ...(kind ? { ai: kind } : {}) });
  }

  #removeBot(name: string): void {
    this.#bots.delete(name);
    this.#profiles.delete(name);
  }

  #ai(name: string, bot: Bot): Member {
    const { team, ally, side } = readStatus(bot.status);
    const profile = this.#profiles.get(name);
    return {
      name,
      kind: "ai",
      team,
      ally,
      faction: SIDES[side],
      ...(bot.ai ? { ai: bot.ai } : {}),
      ...(profile ? { profile } : {}),
    };
  }

  #member(name: string, boss: boolean): Member {
    const person: Person = this.#people.get(name);
    const base = { name, country: person.country, rank: person.rank, skill: person.skill };
    const away = person.away;
    const status = this.#status.get(name);
    if (status === undefined) return { ...base, kind: "spectator", away };
    const { player, team, ally, ready, side } = readStatus(status);
    if (!player) return { ...base, kind: "spectator", away, inGame: person.inGame };
    const faction = SIDES[side];
    return {
      ...base,
      kind: "player",
      team,
      ally,
      ready,
      faction,
      away,
      inGame: person.inGame,
      boss,
    };
  }

  #heard({ user, text }: { user: string; text: string }, ex: boolean, now: number): void {
    if (isManagerState(text)) {
      if (user === this.host) this.#settings = { ...this.#settings, ...managerSettings(text) };
      return;
    }
    const options = user === this.host ? parseAiOptions(text) : undefined;
    if (options) {
      this.#heardAiOptions(options);
      return;
    }
    this.#hearVote(user, text, now);
    this.#say({ user, text }, ex);
  }

  // The autohost's word on a bot's options: its profile now, or none it knows of.
  #heardAiOptions({ name, profile }: { name: string; profile?: string }): void {
    if (profile) this.#profiles.set(name, profile);
    else this.#profiles.delete(name);
  }

  // The host's vote lines move the vote; our own "!vote y" marks how we voted.
  #hearVote(user: string, text: string, now: number): void {
    const event = user === this.host ? parseVoteLine(text) : undefined;
    if (event) this.#votes.apply(event, this.#me, now);
    const choice = user === this.#me ? parseVoteChoice(text) : undefined;
    if (choice) this.#votes.voted(choice);
  }

  #say({ user, text }: { user: string; text: string }, ex: boolean): void {
    this.#said += 1;
    const quiet = user === this.#me && this.#isQuiet(text);
    const line = { n: this.#said, user, text, ex, host: user === this.host };
    this.#lines.push(quiet ? { ...line, quiet } : line);
    if (this.#lines.length > KEPT_LINES) this.#lines.shift();
  }

  #isQuiet(text: string): boolean {
    const at = this.#quiet.indexOf(text);
    if (at >= 0) this.#quiet.splice(at, 1);
    return at >= 0;
  }
}
