// BAR's lobby in a page: a session logged in over a line link (relay-link.ts), and the
// controller (controller.ts) running in the page with a page's hooks. Its calls: battles, state,
// spectate, create (a room of our own), join, ready, start, change (an owner's change of our
// room: AIs, teams, the map), leave; rejoin and knowStart after a reload; the room we are in
// (room: its members and chat; say: a message the user typed, never one of the page's own). What
// a game needs (the game server's address, our start script, the battle's game version and map)
// is the route the state names (route()), handed to the engine's page by the online page.
// The page gives: the account (its name and its password's hash), the battle's content
// (prepare), whether its engine is connected (connections), where a private room is kept.

import type { BattleView, SpectateFilter } from "../lobby/battles.ts";
import type { LineLink } from "../lobby/link.ts";
import type { Context } from "../lobby/lobby-context.ts";
import type { RoomKeeper } from "../lobby/private-room.ts";
import { readStatus, roomSide } from "../lobby/protocol.ts";
import {
  type ChatLine,
  chatMessage,
  type HostState,
  type Member,
  type StartRect,
} from "../lobby/room.ts";
import type { RoomRequest } from "../lobby/room-admin.ts";
import { Scrubber } from "../lobby/scrub.ts";
import { LobbySession } from "../lobby/session.ts";
import type { Vote, VoteEnd } from "../lobby/votes.ts";
import { Controller, type GatewayRoute, type SpectateState } from "./controller.ts";
import { gameHooks, joinHooks } from "./lobby-hooks.ts";
import { type BattleSummary, listedBattles } from "./summary.ts";

export interface Account {
  user: string;
  passwordHash: string; // ../lobby/protocol.ts passwordHash
  clientId: string; // ../lobby/protocol.ts newClientId, kept by the browser
}

export interface PageLobbyOptions {
  lobbyName: string;
  engineVersions: string[]; // the engines the site runs, the default first: a room we open has it
  ais: string[]; // the AIs the site's engine runs (an owner may add these)
  manager: string; // the cluster manager asked for a private room (Host[EU1])
  prepare(battle: BattleView): Promise<void>; // the battle's game version and map, before a join
  connections(): number; // 1 while the page's engine is connected to the game, else 0
  keeper?: RoomKeeper; // where our private room is kept for a later attempt
  log(message: string): void; // scrubbed of the account and the passwords
  event(kind: string, data?: object): void;
}

// The default of the engines (the list's first), which a room we open runs.
function defaultOf(engineVersions: string[]): string {
  const first = engineVersions[0];
  if (first === undefined) throw new Error("the lobby needs an engine version");
  return first;
}

// The lists of battles and rooms.
export interface BattleList {
  engines: string[];
  ais: string[];
  battles: BattleSummary[];
}

// The room we are in, as the page shows it.
export interface RoomState {
  battle: number;
  title: string;
  map: string;
  me: string; // our name in the lobby
  running: boolean; // its game has started
  locked: boolean;
  members: Member[];
  rects: StartRect[]; // the start boxes the autohost set
  settings: HostState; // what the autohost says of the room: teamSize, nbTeams, boss, ...
  vote?: Vote; // the vote that runs
  lastVote?: VoteEnd;
  lines: ChatLine[]; // those after the number asked for
  said: number; // the number of the last line said
  owner: boolean; // the room is ours: its owner's changes may be asked for (change)
  password?: string; // our room's, for friends to join it
  ais: string[]; // the AIs an owner may add
  error?: string; // what was wrong with the last change asked for
  factions: string[]; // the factions a player may take here
  watchable?: boolean; // we spectate while its game runs: change({kind: "watch"}) goes into it
  rejoinable?: boolean; // we left its running game: change({kind: "watch"}) goes back into it
}

// What the user changes of their place in the room.
export interface RoomChange {
  player?: boolean;
  ready?: boolean;
  ally?: number;
  faction?: string; // one of the room's factions (RoomState factions)
}

const TIMES = { launchDelayMs: 5_000, connectTimeoutMs: 120_000, graceMs: 20_000 };
// How long a leave may take before the next request goes ahead anyway (and is refused if the
// lobby is still busy), and how often it is looked at meanwhile.
const LEAVE_MS = 30_000;
const LEAVE_POLL_MS = 100;

// A route id the page keeps for itself (no gateway learns it).
function newRouteId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export class PageLobby {
  readonly user: string; // our name in the lobby
  readonly ended: Promise<string>; // why the lobby ended: "logged out", or the error
  readonly #link: LineLink;
  readonly #session: LobbySession;
  readonly #controller: Controller;
  readonly #options: PageLobbyOptions;
  readonly #routes = new Map<string, GatewayRoute>();
  readonly #filter: SpectateFilter;
  #loggedOut = false;
  #leaving: Promise<void> = Promise.resolve();

  constructor(link: LineLink, context: Context, options: PageLobbyOptions) {
    this.user = context.user;
    this.#link = link;
    this.#session = context.session;
    this.#options = options;
    this.#filter = { engineVersions: options.engineVersions };
    const rooms = { manager: options.manager, engineVersion: defaultOf(options.engineVersions) };
    this.#controller = new Controller(context.session, {
      user: context.user,
      filter: this.#filter,
      prepare: options.prepare,
      takeLock: async () => undefined,
      newRouteId,
      openRoute: (id, route) => this.#routes.set(id, route),
      closeRoute: (id) => this.#routes.delete(id),
      connections: options.connections,
      addSecret: (secret) => context.scrubber.add(secret),
      event: options.event,
      now: Date.now,
      ...TIMES,
      game: gameHooks(context),
      join: joinHooks(context, { ...rooms, keeper: options.keeper }, options.ais),
    });
    this.ended = this.#controller.run().then(
      () => "logged out",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
  }

  // Whether the lobby server ended the login, as it does when the account logs in elsewhere. Our
  // own logout is not one.
  loggedOutByServer = (): boolean => !this.#loggedOut && this.#session.loggedOutByServer();

  battles = async (): Promise<BattleList> => {
    const all = this.#session.battles.list();
    const ours = this.#controller.ownRoomId();
    return {
      engines: this.#options.engineVersions,
      ais: this.#options.ais,
      battles: listedBattles(all, this.#filter, Date.now(), ours),
    };
  };

  state = async (): Promise<SpectateState> => this.#controller.state();

  // When a running battle started (ms since epoch), as the page knew before it was reloaded: its
  // game time is known again (a login sees no start of a battle already running).
  knowStart = (battle: number, startedAt: number): void =>
    this.#session.battles.knowStart(battle, startedAt);

  // The room we are in (with its lines after `since`), or undefined when we are in none.
  room(since = 0): RoomState | undefined {
    const room = this.#session.room();
    const battle = room && this.#session.battles.get(room.battle);
    if (!room || !battle) return undefined;
    const state = this.#controller.state();
    return {
      battle: room.battle,
      title: battle.title,
      map: battle.mapName,
      me: this.user,
      running: battle.running,
      locked: battle.locked,
      members: room.members(battle.users),
      rects: room.startRects(),
      settings: room.settings(),
      vote: room.vote(),
      lastVote: room.lastVote(),
      lines: room.linesSince(since).filter((line) => !line.quiet),
      said: room.said(),
      factions: room.sides(),
      ...(state.watchable ? { watchable: true } : {}),
      ...(state.rejoinable ? { rejoinable: true } : {}),
      ...this.#ownership(room.battle),
    };
  }

  // What the room view needs of our ownership of room `battle`.
  #ownership(battle: number): Pick<RoomState, "owner" | "password" | "ais" | "error"> {
    const state = this.#controller.state();
    const owner = state.owner === true && state.ownRoom?.battle === battle;
    const password = owner ? state.ownRoom?.password : undefined;
    return {
      owner,
      ...(password ? { password } : {}),
      ais: this.#options.ais,
      ...(state.roomError ? { error: state.roomError } : {}),
    };
  }

  // Says what the user typed in the room we are in (SAYBATTLE); throws when we are in none or
  // there is nothing to say. The lobby echoes it to the room, us included.
  say = (text: string): void => {
    if (!this.#session.room()) throw new Error("not in a room");
    this.#session.sayBattle(chatMessage(text));
  };

  // Plays or spectates, takes a team, or sets ready, as the user clicked (MYBATTLESTATUS). Going
  // from spectator to player takes the room's lowest free team number. Throws when we are in no
  // room or its game has started.
  setStatus = (change: RoomChange): void => {
    const room = this.#session.room();
    if (!room) throw new Error("not in a room");
    if (this.#session.battles.get(room.battle)?.running) throw new Error("the game has started");
    const mine = room.statusOf(this.user);
    const joining = change.player === true && (mine === undefined || !readStatus(mine).player);
    const { faction, ...rest } = change;
    const side = faction === undefined ? {} : { side: roomSide(faction, room.sides()) };
    this.#session.changeBattleStatus({
      ...(joining ? { team: room.freeTeam() } : {}),
      ...rest,
      ...side,
    });
  };

  // Votes in the room's poll as the user clicked ("!vote y", "!vote n", "!vote b"); throws when no
  // vote runs.
  vote = (choice: "yes" | "no" | "blank"): void => {
    if (!this.#session.room()?.vote()) throw new Error("no vote is running");
    this.#session.sayBattle(`!vote ${choice[0]}`);
  };

  // The game an open route leads to: the game server, our start script, {game, map}.
  route(id: string): GatewayRoute | undefined {
    return this.#routes.get(id);
  }

  spectate = (battle: number) => this.#act(() => this.#controller.request(battle));
  // A room of our own on BAR's server, joined as its owner (`public`: listed, no password).
  create = ({ public: open = false } = {}) =>
    this.#act(() => this.#controller.requestCreate({ public: open }));
  // Joins a room not yet started, as a player or (`spectator`) as a spectator; `owner`: our own
  // room, back after a reload.
  join = (battle: number, password?: string, { spectator = false, owner = false } = {}) =>
    this.#act(() => this.#controller.requestJoin(battle, password, spectator, owner));
  // Back into a running battle we were in before the page was reloaded (its room's password;
  // `ours`: a game of our own room, stopped once we leave if nobody else plays it).
  rejoin = (battle: number, options: { password?: string; ours: boolean }) =>
    this.#act(() => this.#controller.requestRejoin(battle, options));
  ready = (ready: boolean) => this.#act(() => this.#controller.setReady(ready));
  start = () => this.#act(() => this.#controller.requestStart());
  // An owner's change of our room (room-admin.ts): an AI added, moved or removed, a player moved,
  // the map; what was wrong with it shows in the state's roomError.
  change = (request: RoomRequest) => this.#act(() => this.#controller.requestInRoom(request));
  // Leaves what runs; resolves once it is left, and a request made meanwhile waits for that.
  leave = async (): Promise<SpectateState> => {
    this.#controller.leave();
    this.#leaving = this.#settled(() => this.#controller.busy());
    await this.#leaving;
    return this.#controller.state();
  };
  // Leaves the game, back to its room; resolves as leave does.
  leaveGame = async (): Promise<SpectateState> => {
    this.#controller.leaveGame();
    this.#leaving = this.#settled(() => this.#controller.busy() && !this.#inRoom());
    await this.#leaving;
    return this.#controller.state();
  };

  // Leaves what runs, says EXIT and closes the link (once).
  logout = async (): Promise<void> => {
    if (!this.#session.closed() && !this.#loggedOut) this.#session.exit();
    this.#loggedOut = true;
    this.#controller.stop();
    await this.ended;
  };

  // Bytes through the link so far.
  traffic(): { sent: number; received: number } {
    return { sent: this.#link.bytesSent, received: this.#link.bytesReceived };
  }

  async #act(request: () => void): Promise<SpectateState> {
    await this.#leaving;
    request();
    return this.#controller.state();
  }

  #inRoom(): boolean {
    return this.#controller.state().phase === "room";
  }

  // Until what we left is over (or LEAVE_MS has passed).
  async #settled(leaving: () => boolean): Promise<void> {
    const until = Date.now() + LEAVE_MS;
    while (leaving() && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, LEAVE_POLL_MS));
  }
}

// Logs in over `link` and starts the page's lobby; rejects (and closes the link) when the lobby
// refuses the login.
export async function logIn(
  link: LineLink,
  account: Account,
  options: PageLobbyOptions,
): Promise<PageLobby> {
  const scrubber = new Scrubber([account.user, account.passwordHash]);
  const log = (message: string) => options.log(scrubber.scrub(message));
  const session = new LobbySession(link, log);
  try {
    const user = await session.login({ ...account, lobbyName: options.lobbyName });
    scrubber.add(user); // as the lobby spells it
    const event = (kind: string, data: object = {}) => options.event(kind, data);
    return new PageLobby(link, { session, scrubber, log, event, user }, { ...options, log });
  } catch (error) {
    link.close();
    throw error;
  }
}
