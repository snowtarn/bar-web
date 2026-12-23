// One spectate or one game at a time, driven from the page. A spectate: prepare the battle's
// content, take the lock, join as spectator, ask the autohost to let us into the running game,
// open the route to its game server and wait while the page watches. A join as a player (join):
// prepare the room's content, join it as a player and wait in the room (the page may set our
// ready flag and ask for the start) until the autohost goes in game; then open the route with our
// start script and watch as for a spectate. A room of our own (create): a passworded room on
// BAR's server ("!privatehost", as BAR's lobby opens one), joined as a player and claimed
// ("!boss"), with nobody else in it until we add AIs or friends join; its owner's changes (AIs,
// teams, the map: ../lobby/room-admin.ts) are sent from the room's loop. Its start opens the
// route first and asks the autohost to start only once the page's engine has connected (the game
// server quits when no client comes within 30 s of its start, and a page may take longer to
// load); once we leave, a game of ours that nobody else plays is stopped. A rejoin: back into a
// running game we were in before the page was reloaded, as a player or a spectator: join its
// room again (the autohost gives the game server the new script password of one it knows:
// SPADS's cbJoinedBattle, as BYAR-Chobby's "Rejoin"), open the route and watch as for a
// spectate; the game server takes our name back as the player it was
// (CGameServer::BindConnection) and resends the game from its start. Each route has a new random
// id (newRouteId), told to the page in the state: a page learns it only from this controller.
// The controller is the lobby session's only reader (run() keeps it answered), so everything that
// talks to the lobby runs here (the page's room requests wait for the room's loop).

import type { BattleView, SpectateFilter } from "../lobby/battles.ts";
import { refusal, rejoinRefusal, roomRefusal } from "../lobby/battles.ts";
import type { RoomView } from "../lobby/join-player.ts";
import { STOP_AFTER_MS } from "../lobby/private-room.ts";
import { startScript } from "../lobby/protocol.ts";
import { OWNER_ONLY, type RoomRequest } from "../lobby/room-admin.ts";
import { type BattleSummary, summarize } from "./summary.ts";

// What the owner is told when BAR's autohost did not make us the boss of our room.
// A public room found empty (public-room.ts) whose autohost would not make us its boss: someone
// was in it after all (the lobby says how many spectate, not who plays). It is left.
export const PUBLIC_TAKEN =
  "That room was not free after all, so we left it. Create a public game again.";

export const NOT_BOSS =
  "BAR's server did not make you this room's boss: it may refuse changes. Leave and create another.";

// How a game of the room we are in begins (#inRoom): its start, our room's start, a watch, or the
// way back into one we left.
const GAME_WAYS = ["started", "arm", "watch", "rejoin"];
// Why a game ended for us when the page left it but not its room (leaveGame).
const LEFT_GAME = "left-game";
const IN_GAME: Phase[] = ["ready", "armed", "starting", "playing"];

// How a room's running game is entered from the room: a spectator watches it, and a player who
// left it goes back.
type Entry = "watch" | "rejoin";
const entered = (entry: Entry | undefined) => ({
  watchable: entry === "watch",
  rejoinable: entry === "rejoin",
});
const IN_NO_ROOM = { watchable: undefined, rejoinable: undefined };

export type Phase =
  | "idle"
  | "preparing" // the battle's game version and map onto the data host
  | "waiting" // for the machine's lock
  | "joining" // the lobby's join, the autohost's answer
  | "ready" // the game server's route is open; the page connects
  | "armed" // our room: the route is open; the game starts when the page's engine connects
  | "starting" // our room: the autohost is asked to start the game
  | "playing" // our room: the game runs
  | "room" // join: in the room as a player, until its game starts
  | "opening" // create: asking for a room of ours
  | "failed";

export type Job =
  | { kind: "spectate"; battle: number }
  | { kind: "create"; public: boolean }
  | { kind: "join"; battle: number; password?: string; spectator?: boolean; owner?: boolean }
  | { kind: "rejoin"; battle: number; password?: string; ours: boolean };

// A room joined as a player: someone else's, or ours (`owner`, with its password; `public`: our
// public room, claimed as BAR's lobby claims one).
interface RoomJob {
  battle: number;
  password?: string;
  spectator?: boolean;
  owner?: boolean;
  public?: boolean;
  entry?: Entry; // into its running game
}

export interface SpectateState {
  phase: Phase;
  kind?: Job["kind"];
  battle?: BattleSummary;
  error?: string;
  ended?: string; // why the last spectate ended (idle again): "battle-ended", "page-gone", ...
  connected: boolean; // the page's engine is connected through the gateway
  route?: string; // the gateway's route id while one is open
  spectator?: boolean; // join: asked to be a spectator (once in the room, `room` says what we are)
  room?: RoomView; // join: where we are in the room
  owner?: boolean; // the room is ours: its owner's changes may be asked for
  ownRoom?: { battle: number; password?: string }; // our room, once open (a rejoin needs its password)
  roomError?: string; // what was wrong with the last change asked for in the room
  watchable?: boolean; // we spectate in a room whose game runs: "watch" takes us into it
  rejoinable?: boolean; // we left our room's game and it still runs: "watch" takes us back into it
}

export interface LobbyLike {
  battles: { get(id: number): BattleView | undefined };
  idle(ms: number): Promise<void>;
  joinAsSpectator(battleId: number, password?: string): Promise<string>;
  askToWatch(): void;
  leave(): void;
  closed(): boolean; // the lobby has closed the connection
}

export interface GatewayRoute {
  host: string;
  port: number;
  script: string;
  battle: string; // JSON {game, map}
}

// The lobby's side of a join as a player (lobby/join-player.ts) and of a room of ours.
export interface JoinHooks {
  // Our script password; `spectator`: in the room as a spectator, not a player.
  join(
    battle: BattleView,
    password: string | undefined,
    options?: { spectator?: boolean },
  ): Promise<string>;
  room(battle: BattleView): RoomView;
  setReady(ready: boolean): void;
  start(): void; // "!cv start"
  // a private room ("!privatehost") or (`public`) an empty public one (public-room.ts), not joined
  openRoom(options: { public: boolean }): Promise<{ battle: BattleView; password?: string }>;
  // our room, joined: "!boss" (`public`: then "!preset custom"); whether the autohost made us boss
  claim(options: { public: boolean }): Promise<boolean>;
  admin(request: RoomRequest): void; // an owner's change (room-admin.ts); throws what is wrong
}

// The lobby's side of a game in a room of ours.
export interface GameHooks {
  start(battle: BattleView): Promise<void>; // "!cv start", until the autohost is in game
  strangers(battle: BattleView): number; // users in the room other than its autohost and us
  stop(battle: BattleView, afterMs: number): Promise<void>; // "!stop" if the game still runs then
}

// The machine's lock while held (lock.ts HeldLock in Node; a page has none).
export interface HeldLock {
  release(): Promise<void>;
}

export interface Hooks {
  user: string; // our name in the lobby
  filter: SpectateFilter;
  prepare(battle: BattleView): Promise<void>;
  takeLock(): Promise<HeldLock | undefined>;
  newRouteId(): string; // a new random route id
  openRoute(id: string, route: GatewayRoute): void;
  closeRoute(id: string): void;
  connections(): number; // the page's WebSockets open at the gateway
  addSecret(secret: string): void; // for the log's scrubber
  event(kind: string, data?: object): void;
  now(): number;
  launchDelayMs: number;
  connectTimeoutMs: number; // how long the page may take to connect
  graceMs: number; // how long it may be gone before we leave
  game?: GameHooks; // absent: no room of ours is started here
  join?: JoinHooks; // absent: no room is joined as a player here
}

const TICK_MS = 1000;
const IDLE_MS = 500;
const CONNECT_TICK_MS = 250; // the game starts this soon after the page's engine connects
const ROOM_TICK_MS = 250; // the page's ready and start requests are sent this soon

// The gateway's route to a battle's game server, with our start script.
function routeTo(battle: BattleView, script: string): GatewayRoute {
  return {
    host: battle.ip,
    port: battle.port,
    script,
    battle: JSON.stringify({
      game: battle.gameName,
      map: battle.mapName,
      engine: battle.engineVersion,
    }),
  };
}

export class Controller {
  readonly #lobby: LobbyLike;
  readonly #hooks: Hooks;
  #state: SpectateState = { phase: "idle", connected: false };
  #wanted: Job | undefined;
  #leaveRequested = false;
  #leaveGameRequested = false;
  #stopped = false;
  #roomRequests: RoomRequest[] = [];
  #ownRoom: { battle: number; password?: string } | undefined;

  constructor(lobby: LobbyLike, hooks: Hooks) {
    this.#lobby = lobby;
    this.#hooks = hooks;
  }

  // The state, with the battle's game time as of now.
  state(): SpectateState {
    const connected = this.#hooks.connections() > 0;
    const battle = this.#state.battle && this.#lobby.battles.get(this.#state.battle.id);
    return {
      ...this.#state,
      ...(battle ? { battle: this.#summary(battle) } : {}),
      ...(this.#ownRoom ? { ownRoom: this.#ownRoom } : {}),
      connected,
    };
  }

  // Our room, if we have opened one.
  ownRoomId(): number | undefined {
    return this.#ownRoom?.battle;
  }

  busy(): boolean {
    return this.#state.phase !== "idle" && this.#state.phase !== "failed";
  }

  // Asks to spectate a battle; throws when one is under way or this one cannot be joined.
  request(battleId: number): void {
    if (this.busy() || this.#wanted !== undefined) throw new Error("a battle is being spectated");
    const battle = this.#lobby.battles.get(battleId);
    const reason = battle ? refusal(battle, this.#hooks.filter) : "no such battle";
    if (reason) throw new Error(`cannot spectate battle ${battleId}: ${reason}`);
    this.#wanted = { kind: "spectate", battle: battleId };
    this.#prepare("spectate", battle as BattleView);
  }

  // Asks for a room of our own; throws when something is under way or no room is made here.
  // (`public`: listed for everyone, no password).
  requestCreate(options: { public: boolean } = { public: false }): void {
    if (this.busy() || this.#wanted !== undefined) throw new Error("a battle is under way");
    if (!this.#hooks.game || !this.#hooks.join) throw new Error("no rooms are made here");
    this.#wanted = { kind: "create", public: options.public };
    this.#state = { phase: "opening", kind: "create", connected: false };
  }

  // Asks to join a room not yet started as a player, or any room as a spectator (`spectator`: in
  // a room whose game runs, "watch" then takes us into the game; `owner`: our own room, back
  // after a reload); throws when something is under way, no rooms are joined here, or this room
  // cannot be joined.
  requestJoin(
    battleId: number,
    password: string | undefined,
    spectator = false,
    owner = false,
  ): void {
    if (this.busy() || this.#wanted !== undefined) throw new Error("a battle is under way");
    if (!this.#hooks.join) throw new Error("no room is joined as a player here");
    const battle = this.#lobby.battles.get(battleId);
    const reason = battle ? roomRefusal(battle, this.#hooks.filter, spectator) : "no such battle";
    const as = spectator ? "a spectator" : "a player";
    if (reason) throw new Error(`cannot join battle ${battleId} as ${as}: ${reason}`);
    const mine = owner || this.#ownRoom?.battle === battleId;
    const known = this.#ownRoom?.battle === battleId ? this.#ownRoom.password : undefined;
    if ((battle as BattleView).passworded && !password && !known)
      throw new Error("the room needs its password");
    if (owner) this.#ownRoom = { battle: battleId, ...(password ? { password } : {}) };
    this.#wanted = {
      kind: "join",
      battle: battleId,
      password: password || known,
      ...(spectator ? { spectator } : {}),
      ...(mine && !spectator ? { owner: true } : {}),
    };
    this.#prepare("join", battle as BattleView);
    if (spectator) this.#set("preparing", { spectator });
  }

  // Asks to go back into a running battle we were in (the page was reloaded); `password`: its
  // room's; `ours`: a game of our own room (stopped once we leave if nobody else plays it).
  // Throws when something is under way or the battle cannot be rejoined.
  requestRejoin(battleId: number, { password, ours }: { password?: string; ours: boolean }): void {
    if (this.busy() || this.#wanted !== undefined) throw new Error("a battle is under way");
    const battle = this.#lobby.battles.get(battleId);
    const reason = battle ? rejoinRefusal(battle, this.#hooks.filter) : "no such battle";
    if (reason) throw new Error(`cannot rejoin battle ${battleId}: ${reason}`);
    this.#wanted = { kind: "rejoin", battle: battleId, ours, ...(password ? { password } : {}) };
    this.#prepare("rejoin", battle as BattleView);
  }

  // Our ready flag in the room; throws unless we wait in one.
  setReady(ready: boolean): void {
    this.requestInRoom({ kind: ready ? "ready" : "not-ready" });
  }

  // Asks the room's autohost to start; throws unless we wait in a room.
  requestStart(): void {
    this.requestInRoom({ kind: "start" });
  }

  // Asks for `request` in the room we wait in; throws unless we wait in one, or (an owner's
  // change, room-admin.ts OWNER_ONLY) unless it is ours.
  requestInRoom(request: RoomRequest): void {
    if (this.#state.phase !== "room") throw new Error("not in a room");
    if (OWNER_ONLY.includes(request.kind) && !this.#state.owner)
      throw new Error("only the room's owner may change it");
    this.#roomRequests.push(request);
  }

  leave(): void {
    this.#leaveRequested = true;
  }

  // Leaves the game but not its room, as BAR's lobby does. A watch from the list has no room.
  leaveGame(): void {
    if (this.#state.kind === "spectate") this.leave();
    else if (this.inGame()) this.#leaveGameRequested = true;
  }

  inGame(): boolean {
    return IN_GAME.includes(this.#state.phase);
  }

  stop(): void {
    this.#stopped = true;
    this.#leaveRequested = true;
  }

  // Keeps the lobby session answered and runs the requested spectates, until stop().
  async run(): Promise<void> {
    while (!this.#stopped) {
      if (this.#lobby.closed()) throw new Error("the lobby closed the connection");
      const job = this.#wanted;
      this.#wanted = undefined;
      this.#leaveRequested = false;
      this.#leaveGameRequested = false;
      if (job === undefined) await this.#lobby.idle(IDLE_MS);
      else if (job.kind === "spectate") await this.#spectate(job.battle);
      else if (job.kind === "create") await this.#create(job, this.#hooks.join as JoinHooks);
      else if (job.kind === "join") await this.#joinAsPlayer(job, this.#hooks.join as JoinHooks);
      else await this.#rejoin(job);
    }
  }

  #prepare(kind: Job["kind"], battle: BattleView): void {
    this.#state = { phase: "preparing", kind, battle: this.#summary(battle), connected: false };
  }

  #summary(battle: BattleView): BattleSummary {
    return summarize(battle, this.#hooks.filter, this.#hooks.now());
  }

  #set(phase: Phase, extra: Partial<SpectateState> = {}): void {
    this.#state = { ...this.#state, phase, ...extra };
  }

  async #spectate(id: number): Promise<void> {
    let lock: HeldLock | undefined;
    let joined = false;
    try {
      const battle = this.#current(id);
      this.#hooks.event("chosen", { battle: id });
      await this.#hooks.prepare(battle);
      this.#set("waiting");
      lock = await this.#hooks.takeLock();
      joined = true;
      await this.#join(this.#current(id));
      this.#set("ready", { error: undefined, ended: undefined });
      this.#hooks.event("ready");
      const ended = await this.#watch(id);
      this.#hooks.event(ended);
      this.#set("idle", { battle: undefined, ended });
    } catch (error) {
      this.#fail(error);
    } finally {
      this.#closeRoute();
      if (joined) this.#lobby.leave();
      await lock?.release();
      this.#hooks.event("left");
    }
  }

  async #rejoin(job: { battle: number; password?: string; ours: boolean }): Promise<void> {
    let lock: HeldLock | undefined;
    let battle: BattleView | undefined;
    let ended: string | undefined;
    try {
      battle = this.#rejoinable(job.battle);
      this.#hooks.event("rejoin", { battle: job.battle });
      await this.#hooks.prepare(battle);
      this.#set("waiting");
      lock = await this.#hooks.takeLock();
      this.#set("joining");
      const scriptPassword = await this.#lobby.joinAsSpectator(job.battle, job.password);
      this.#hooks.addSecret(scriptPassword);
      this.#hooks.event("joined", { battle: job.battle });
      await this.#lobby.idle(this.#hooks.launchDelayMs); // the autohost tells the game server
      this.#openRoute(this.#rejoinable(job.battle), scriptPassword);
      this.#set("ready", { error: undefined, ended: undefined });
      this.#hooks.event("ready");
      ended = await this.#watch(job.battle);
      this.#hooks.event(ended);
      if (ended !== LEFT_GAME) this.#set("idle", { battle: undefined, ended });
    } catch (error) {
      this.#fail(error);
    } finally {
      this.#closeRoute();
      if (battle && job.ours) await this.#stopIfAlone(battle); // said in its room
      if (battle) this.#lobby.leave();
      await lock?.release();
      this.#hooks.event("left");
    }
    if (ended === LEFT_GAME) await this.#toRoomOf(job);
  }

  // From a rejoined game to its room, joined again: a rejoin itself knows only the game.
  async #toRoomOf({
    battle,
    password,
    ours,
  }: {
    battle: number;
    password?: string;
    ours: boolean;
  }) {
    const { join } = this.#hooks;
    if (!join) return this.#done(LEFT_GAME);
    const running = this.#lobby.battles.get(battle)?.running === true;
    if (ours) this.#ownRoom = { battle, ...(password ? { password } : {}) };
    this.#set("joining", { kind: "join" });
    const as: Partial<RoomJob> = running ? { spectator: true, entry: "rejoin" } : { owner: ours };
    await this.#joinAsPlayer({ battle, password, ...as }, join);
  }

  // A running battle we may go back into.
  #rejoinable(id: number): BattleView {
    const battle = this.#lobby.battles.get(id);
    if (!battle) throw new Error("the battle has ended");
    const reason = rejoinRefusal(battle, this.#hooks.filter);
    if (reason) throw new Error(`cannot rejoin: ${reason}`);
    return battle;
  }

  // Undefined once the page's engine has connected; else why the game is not started.
  async #untilConnected(): Promise<string | undefined> {
    const since = this.#hooks.now();
    while (!this.#leaveRequested) {
      if (this.#leaveGameRequested) return LEFT_GAME;
      if (this.#hooks.connections() > 0) return undefined;
      if (this.#lobby.closed()) return "lobby-closed";
      if (this.#hooks.now() - since > this.#hooks.connectTimeoutMs) return "page-never-came";
      await this.#lobby.idle(CONNECT_TICK_MS);
    }
    return "leave-requested";
  }

  #fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.#hooks.event("failed", { error: message });
    this.#set("failed", { error: message });
  }

  #current(id: number): BattleView {
    const battle = this.#lobby.battles.get(id);
    if (!battle?.running) throw new Error("the battle ended");
    const reason = refusal(battle, this.#hooks.filter);
    if (reason) throw new Error(`cannot spectate: ${reason}`);
    return battle;
  }

  async #join(battle: BattleView): Promise<void> {
    this.#set("joining");
    const scriptPassword = await this.#lobby.joinAsSpectator(battle.id);
    this.#hooks.addSecret(scriptPassword);
    this.#hooks.event("joined", { battle: battle.id });
    await this.#askToWatch();
    this.#openRoute(battle, scriptPassword);
  }

  // In a running game's room: the autohost asked to let us into the game, and time given.
  async #askToWatch(): Promise<void> {
    await this.#lobby.idle(1_000);
    this.#lobby.askToWatch();
    this.#hooks.event("asked-to-watch");
    await this.#lobby.idle(this.#hooks.launchDelayMs);
  }

  // Opens the route to the battle's game server, with our start script.
  #openRoute(battle: BattleView, scriptPassword: string): void {
    const script = startScript(battle, this.#hooks.user, scriptPassword);
    const id = this.#hooks.newRouteId();
    this.#hooks.openRoute(id, routeTo(battle, script));
    this.#set(this.#state.phase, { route: id });
  }

  #closeRoute(): void {
    if (this.#state.route !== undefined) this.#hooks.closeRoute(this.#state.route);
    this.#set(this.#state.phase, { route: undefined });
  }

  async #joinAsPlayer(job: RoomJob, join: JoinHooks): Promise<void> {
    let joined = false;
    let battle: BattleView | undefined;
    let started = false;
    const owner = job.owner === true;
    try {
      const spectator = job.spectator === true;
      battle = this.#room(job.battle, spectator);
      this.#hooks.event(owner ? "own-room" : "chosen-as-player", { battle: job.battle });
      await this.#hooks.prepare(battle);
      this.#set("joining", { battle: this.#summary(battle) }); // a room we opened is new here
      joined = true;
      const scriptPassword = await join.join(this.#room(job.battle, spectator), job.password, {
        spectator,
      });
      this.#hooks.addSecret(scriptPassword);
      const boss = owner ? await join.claim({ public: job.public === true }) : true;
      if (!boss && job.public) throw new Error(PUBLIC_TAKEN);
      let entry = job.entry ?? (spectator && battle.running ? "watch" : undefined);
      this.#set("room", {
        room: join.room(battle),
        owner,
        ...entered(entry),
        error: undefined,
        ended: undefined,
        ...(boss ? {} : { roomError: NOT_BOSS }),
      });
      // the room, a game, and back in the room once its game is over or we left it, until we leave
      for (;;) {
        const inRoom = await this.#inRoom(battle, join, { owner, entry, started });
        if (!GAME_WAYS.includes(inRoom)) return this.#done(inRoom);
        const game = await this.#play(job.battle, inRoom, scriptPassword, join);
        started = game.started || (started && inRoom === "rejoin");
        this.#hooks.event(game.ended);
        const left = game.ended === LEFT_GAME;
        if ((game.unstarted && !left) || !this.#roomStays(job.battle, game.ended))
          return this.#done(game.ended);
        const played = this.#state.room?.player !== false;
        battle = this.#lobby.battles.get(job.battle) ?? battle;
        started = started && battle.running;
        entry = left && battle.running ? (played ? "rejoin" : "watch") : undefined;
        this.#hooks.event("back-in-room");
        this.#set("room", { room: join.room(battle), ...entered(entry), error: undefined });
      }
    } catch (error) {
      this.#fail(error);
    } finally {
      this.#closeRoute();
      this.#roomRequests = [];
      if (started && battle) await this.#stopIfAlone(battle);
      if (joined) this.#lobby.leave();
      this.#hooks.event("left");
    }
  }

  // One game of the room we are in (`way`: how it began, #inRoom's), until it ends or we leave:
  // why it ended, whether it was our room's game that we started, and whether that did not start.
  async #play(
    id: number,
    way: string,
    scriptPassword: string,
    join: JoinHooks,
  ): Promise<{ ended: string; started: boolean; unstarted?: boolean }> {
    let lock: HeldLock | undefined;
    this.#leaveGameRequested = false;
    try {
      // the room's map may have changed since the join: its content is fetched again first
      const battle = this.#lobby.battles.get(id);
      if (!battle) return { ended: "room-closed", started: false };
      await this.#hooks.prepare(battle);
      lock = await this.#hooks.takeLock();
      if (way === "watch") await this.#askToWatch();
      this.#openRoute(battle, scriptPassword);
      if (way === "arm") {
        const notStarted = await this.#startOurs(battle, join);
        if (notStarted !== undefined) return { ended: notStarted, started: false, unstarted: true };
      } else {
        const room = join.room(battle);
        // the game server knows us as its player, even in the room's list of spectators
        this.#set("ready", {
          room: way === "rejoin" ? { ...room, player: true } : room,
          ...IN_NO_ROOM,
        });
      }
      this.#hooks.event("ready");
      return { ended: await this.#watch(id), started: way === "arm" };
    } finally {
      this.#closeRoute();
      await lock?.release();
    }
  }

  // Whether we stay in room `id` after its game ended (`ended`): the room is still there, and its
  // game is over or is all we left.
  #roomStays(id: number, ended: string): boolean {
    if (ended === "leave-requested" || ended === "lobby-closed") return false;
    const battle = this.#lobby.battles.get(id);
    return battle !== undefined && (!battle.running || ended === LEFT_GAME);
  }

  // Done with a room: idle again, `ended` saying why.
  #done(ended: string): void {
    this.#set("idle", {
      battle: undefined,
      room: undefined,
      owner: undefined,
      ...IN_NO_ROOM,
      ended,
    });
  }

  // Our room's start, its route open: ready, then (once the page's engine has connected) the
  // autohost asked to start; undefined once the game runs, else why it did not start.
  async #startOurs(battle: BattleView, join: JoinHooks): Promise<string | undefined> {
    join.setReady(true); // the autohost starts no game with a player not ready
    this.#set("armed");
    this.#hooks.event("armed", { battle: battle.id });
    const notConnected = await this.#untilConnected();
    if (notConnected !== undefined) return notConnected;
    this.#set("starting");
    await (this.#hooks.game as GameHooks).start(battle);
    this.#set("playing");
    return undefined;
  }

  // Once we have left a game of ours: stopped when nobody else plays it ("!stop" in its room).
  async #stopIfAlone(battle: BattleView, afterMs = STOP_AFTER_MS): Promise<void> {
    const game = this.#hooks.game;
    if (game && game.strangers(battle) === 0) await game.stop(battle, afterMs);
  }

  // A room not yet started that we may join as a player.
  #room(id: number, spectator = false): BattleView {
    const battle = this.#lobby.battles.get(id);
    if (!battle) throw new Error("the room has closed");
    const reason = roomRefusal(battle, this.#hooks.filter, spectator);
    if (reason) throw new Error(`cannot join the room: ${reason}`);
    return battle;
  }

  // In the room until its game starts ("started"), or (`owner`) until we ask our room to start
  // ("arm"), sending the page's requests; else why not. `entry`: the game already runs, and the
  // page's "watch" takes us into it. `started`: it is ours, and stopped if we stay out of it.
  async #inRoom(
    battle: BattleView,
    join: JoinHooks,
    { owner, entry, started }: { owner: boolean; entry: Entry | undefined; started: boolean },
  ): Promise<string> {
    let waiting = entry;
    let stopAt = started ? this.#hooks.now() + STOP_AFTER_MS : Number.POSITIVE_INFINITY;
    while (!this.#leaveRequested) {
      for (const request of this.#roomRequests.splice(0)) {
        if (request.kind === "start" && owner) return "arm";
        if (request.kind === "watch" && waiting) return waiting;
        if (request.kind !== "watch") this.#ask(request, join);
      }
      await this.#lobby.idle(ROOM_TICK_MS);
      if (this.#lobby.closed()) return "lobby-closed";
      const now = this.#lobby.battles.get(battle.id);
      if (!now) return "room-closed";
      if (!now.running) waiting = undefined;
      else if (!waiting) return "started";
      this.#set("room", { room: join.room(battle), ...entered(waiting) });
      if (!now.running || this.#hooks.now() < stopAt) continue;
      stopAt = Number.POSITIVE_INFINITY;
      await this.#stopIfAlone(now, 0);
    }
    return "leave-requested";
  }

  // Sends one of the page's room requests; what was wrong with one shows in the state.
  #ask(request: RoomRequest, join: JoinHooks): void {
    try {
      if (request.kind === "start") join.start();
      else if (request.kind === "ready" || request.kind === "not-ready")
        join.setReady(request.kind === "ready");
      else join.admin(request);
      this.#set("room", { roomError: undefined });
    } catch (error) {
      this.#set("room", { roomError: error instanceof Error ? error.message : String(error) });
    }
  }

  // A room of our own: opened, then joined as its owner.
  async #create(job: { public: boolean }, join: JoinHooks): Promise<void> {
    try {
      this.#hooks.event("create", { public: job.public });
      const room = await join.openRoom({ public: job.public });
      this.#ownRoom = {
        battle: room.battle.id,
        ...(room.password ? { password: room.password } : {}),
      };
      this.#hooks.event("room-open", { battle: room.battle.id });
    } catch (error) {
      return this.#fail(error);
    }
    await this.#joinAsPlayer(
      {
        battle: this.#ownRoom.battle,
        password: this.#ownRoom.password,
        owner: true,
        public: job.public,
      },
      join,
    );
  }

  // Until the page leaves the game, its connection is gone for too long, or the battle ends; why it ended.
  async #watch(id: number): Promise<string> {
    let lastSeen = this.#hooks.now();
    let everConnected = false;
    while (!this.#leaveRequested) {
      if (this.#leaveGameRequested) return LEFT_GAME;
      await this.#lobby.idle(TICK_MS);
      const now = this.#hooks.now();
      if (this.#lobby.closed()) return "lobby-closed";
      if (!this.#lobby.battles.get(id)?.running) return "battle-ended";
      if (this.#hooks.connections() > 0) {
        everConnected = true;
        lastSeen = now;
      } else if (now - lastSeen > this.#patience(everConnected)) {
        return everConnected ? "page-gone" : "page-never-came";
      }
    }
    return "leave-requested";
  }

  #patience(everConnected: boolean): number {
    return everConnected ? this.#hooks.graceMs : this.#hooks.connectTimeoutMs;
  }
}
