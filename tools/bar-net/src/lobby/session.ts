// A logged-in lobby session: the battle list, and joining one battle as spectator or player. It
// sends only what its callers ask for: LOGIN, PING, JOINBATTLE, MYBATTLESTATUS, "!joinas spec"
// to the autohost (as BAR's lobby does before it watches a running game: the autohost then adds
// us to the game server), and for a private game against an AI (vs-ai.ts) what BAR's lobby sends
// to host one: a private message to a cluster manager, battle-room commands to the autohost and
// ADDBOT; what the user types in the room's chat (SAYBATTLE, sayBattle); LEAVEBATTLE and EXIT.
// The room we are in (room.ts: its members and chat) is kept from the server's lines.

import { type BattleEvent, Battles } from "./battles.ts";
import type { LineLink } from "./link.ts";
import { LobbyError, refusedLogin } from "./lobby-error.ts";
import { People } from "./people.ts";
import {
  changeStatus,
  type Line,
  loginCommand,
  newScriptPassword,
  parseClientBattleStatus,
  parseSaid,
  parseUser,
  SPECTATOR_STATUS,
} from "./protocol.ts";
import { Room } from "./room.ts";
import type { LobbyLine } from "./room-admin.ts";

export interface Said {
  kind: "private" | "battle";
  user: string;
  message: string;
}

export interface LoginOptions {
  user: string;
  passwordHash: string; // protocol.ts passwordHash: the password never reaches the session
  lobbyName: string;
  clientId: string;
}

// Server commands worth a line in the log: about us, not about other users.
const LOGGED = new Set([
  "TASSERVER",
  "ACCEPTED",
  "DENIED",
  "AGREEMENT",
  "LOGININFOEND",
  "JOINBATTLE",
  "JOINBATTLEFAILED",
  "REQUESTBATTLESTATUS",
  "SERVERMSG",
  "SERVERMSGBOX",
  "SAIDPRIVATE",
  "SAIDPRIVATEEX",
  "s.system.disconnect",
]);

// What the server says before it closes the connection of a login it ended: mostly because the
// account logged in elsewhere (Teiserver gives a ban or a rename the same reason). Its other
// reasons, such as "Heartbeat" for a page that slept, are ends of the connection only.
const LOGGED_OUT = "Logged out";

const MY_BATTLE = new Set([
  "JOINEDBATTLE",
  "LEFTBATTLE",
  "UPDATEBATTLEINFO",
  "FORCEQUITBATTLE",
  "ADDBOT",
  "REMOVEBOT",
  "UPDATEBOT",
]);
const TO_ME = new Set([
  "SAIDBATTLE",
  "SAIDBATTLEEX",
  "CLIENTBATTLESTATUS",
  "ADDSTARTRECT",
  "REMOVESTARTRECT",
]);
// The room's script tags, to us too but too long for the log.
const SCRIPT_TAGS = new Set(["SETSCRIPTTAGS", "REMOVESCRIPTTAGS"]);

export class LobbySession {
  readonly battles = new Battles();
  readonly people = new People();
  readonly #connection: LineLink;
  readonly #events: BattleEvent[] = [];
  readonly #users = new Set<string>();
  readonly #said: Said[] = [];
  readonly #hooks: ((line: Line) => void)[] = [];
  #myBattle: number | undefined;
  #room: Room | undefined;
  #me = "";
  #statusOf = new Map<string, number>();
  #myStatus = `${SPECTATOR_STATUS} 0`;
  #pending: Promise<Line | undefined> | undefined;
  #closed = false;
  #loggedOut = false;

  readonly #log: (message: string) => void;

  constructor(connection: LineLink, log: (message: string) => void) {
    this.#connection = connection;
    this.#log = log;
  }

  // Logs in and reads the initial state up to LOGININFOEND; resolves with the account's name in
  // the lobby.
  async login(options: LoginOptions): Promise<string> {
    await this.#expect((line) => line.command === "TASSERVER", "greeting");
    this.#connection.send(
      loginCommand(options.user, options.passwordHash, options.lobbyName, options.clientId),
    );
    const reply = await this.#loginReply();
    if (reply.command !== "ACCEPTED") throw refusedLogin(reply.command, reply.args);
    this.#me = reply.args.trim();
    await this.#expect((line) => line.command === "LOGININFOEND", "initial state");
    // Battles already running at login were not seen to start.
    this.#events.length = 0;
    this.battles.forgetStarts();
    return reply.args.trim();
  }

  // The lobby's answer to LOGIN. Teiserver answers QUEUED while its login throttle holds the
  // login back, and ACCEPTED (or DENIED) once it lets it through. A login of an account that is
  // still logged in (a page reloaded before its old connection was seen to close) is not refused:
  // Teiserver disconnects the old session and accepts the new one a second later.
  async #loginReply(): Promise<Line> {
    const answers = ["ACCEPTED", "DENIED", "AGREEMENT", "AGREEMENTEND", "QUEUED"];
    for (;;) {
      const reply = await this.#expect((line) => answers.includes(line.command), "login reply");
      if (reply.command !== "QUEUED") return reply;
      this.#log("login queued by the lobby: waiting");
    }
  }

  // True once the lobby has closed the connection.
  closed(): boolean {
    return this.#closed;
  }

  // True once the lobby server ended this login itself (LOGGED_OUT).
  loggedOutByServer(): boolean {
    return this.#loggedOut;
  }

  // The next battle start or end the session sees, within the time given.
  async nextEvent(timeoutMs: number): Promise<BattleEvent | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (this.#events.length === 0 && Date.now() < deadline) {
      if ((await this.#read(deadline - Date.now())) === undefined) break;
    }
    return this.#events.shift();
  }

  // Reads and applies lines for the time given (keeps the session's state current).
  async idle(ms: number): Promise<void> {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if ((await this.#read(deadline - Date.now())) === undefined) break;
    }
  }

  // Joins a battle as spectator (with the room's password when it has one); resolves with the
  // script password the game server will expect.
  joinAsSpectator(battleId: number, password = "empty"): Promise<string> {
    return this.#join(battleId, password, `${SPECTATOR_STATUS} 0`);
  }

  // Joins a battle with its password, answering the autohost's status requests with `status`
  // and `color` (a player's, protocol.ts battleStatus); resolves with the script password.
  joinAsPlayer(battleId: number, password: string, status: string, color: number) {
    return this.#join(battleId, password, `${status} ${color}`);
  }

  // Our battle status as the server last told it (it may move us to another team), if it did.
  myBattleStatus(): number | undefined {
    return this.#statusOf.get(this.#me);
  }

  // Sends our battle status, which also answers the server's later status requests.
  setBattleStatus(status: string, color: number): void {
    this.#myStatus = `${status} ${color}`;
    this.#connection.send(`MYBATTLESTATUS ${this.#myStatus}`);
  }

  // The users online now (ADDUSER less REMOVEUSER).
  users(): string[] {
    return [...this.#users];
  }

  // The next private or battle-room message that `match` accepts, within the time given; the
  // others are dropped.
  async nextSaid(timeoutMs: number, match: (said: Said) => boolean): Promise<Said | undefined> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const said = this.#said.shift();
      if (said && match(said)) return said;
      if (said) continue;
      if (Date.now() >= deadline) return undefined;
      if ((await this.#read(deadline - Date.now())) === undefined) return undefined;
    }
  }

  // Calls `hook` on every line before it is logged (to learn secrets the log must not show).
  onLine(hook: (line: Line) => void): void {
    this.#hooks.push(hook);
  }

  // The room we are in (joined, not yet left), if any.
  room(): Room | undefined {
    return this.#room;
  }

  // Changes parts of our battle status in the room (ready, team, ally team, player or spectator),
  // keeping the rest, and tells the server. Only while we are in a room.
  changeBattleStatus(change: Parameters<typeof changeStatus>[1]): void {
    const [own, color] = this.#myStatus.split(" ");
    const status = this.myBattleStatus() ?? Number(own);
    this.setBattleStatus(String(changeStatus(status, change)), Number(color));
  }

  sayBattle(message: string): void {
    this.#connection.send(`SAYBATTLE ${message}`);
  }

  sayPrivate(user: string, message: string): void {
    this.#connection.send(`SAYPRIVATE ${user} ${message}`);
  }

  addBot(name: string, status: string, color: number, ai: string): void {
    this.#connection.send(`ADDBOT ${name} ${status} ${color} ${ai}`);
  }

  // A room owner's line (room-admin.ts linesFor: ADDBOT, UPDATEBOT, REMOVEBOT or SAYBATTLE).
  sendRoomLine(line: LobbyLine): void {
    this.#connection.send(`${line.command} ${line.args}`);
  }

  async #join(battleId: number, password: string, status: string): Promise<string> {
    const scriptPassword = newScriptPassword();
    this.#myBattle = battleId;
    this.#room = new Room(
      battleId,
      this.battles.get(battleId)?.founder ?? "",
      this.people,
      this.#me,
    );
    this.#myStatus = status;
    this.#connection.send(`JOINBATTLE ${battleId} ${password} ${scriptPassword}`);
    const reply = await this.#expect(
      (line) => line.command === "JOINBATTLE" || line.command === "JOINBATTLEFAILED",
      "join reply",
      30_000,
    );
    if (reply.command === "JOINBATTLEFAILED") {
      this.#room = undefined;
      throw new Error(`join refused: ${reply.args}`);
    }
    return scriptPassword;
  }

  // Asks the autohost to let us into the running game as spectator: SPADS then adds our name
  // and script password to the game server (/adduser). BAR's lobby sends the same on "Rejoin".
  askToWatch(): void {
    this.#connection.send("SAYBATTLE !joinas spec");
  }

  leave(): void {
    if (this.#myBattle !== undefined) this.#connection.send("LEAVEBATTLE");
    this.#myBattle = undefined;
    this.#room = undefined;
  }

  exit(): void {
    this.leave();
    this.#connection.send("EXIT");
    this.#connection.close();
  }

  async #expect(match: (line: Line) => boolean, what: string, timeoutMs = 60_000): Promise<Line> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const line = await this.#read(deadline - Date.now());
      if (line === undefined) throw new LobbyError("no_connection", `no ${what} from the lobby`);
      if (line === "timeout") throw new LobbyError("timeout", `no ${what} from the lobby`);
      if (match(line)) return line;
    }
  }

  // Lines about the battle we are in, and messages to us (the autohost explains refusals so).
  #aboutMyBattle(line: Line): boolean {
    if (this.#myBattle === undefined) return false;
    if (MY_BATTLE.has(line.command)) return line.args.startsWith(`${this.#myBattle} `);
    return TO_ME.has(line.command) || SCRIPT_TAGS.has(line.command);
  }

  // One line, applied to the state and answered where the protocol asks; "timeout" when none
  // came in time, undefined once the connection closed. A line that arrives after a timeout is
  // kept for the next read.
  async #read(timeoutMs: number): Promise<Line | "timeout" | undefined> {
    if (timeoutMs <= 0) return "timeout";
    this.#pending ??= this.#connection.next();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    const line = await Promise.race([this.#pending, timeout]);
    clearTimeout(timer);
    if (line === "timeout") return line;
    this.#pending = undefined;
    if (line === undefined) this.#closed = true;
    if (line) this.#handle(line);
    return line;
  }

  #handle(line: Line): void {
    for (const hook of this.#hooks) hook(line);
    if (line.command === "s.system.disconnect" && line.args.trim() === LOGGED_OUT)
      this.#loggedOut = true;
    if (this.#aboutMyBattle(line)) this.#room?.apply(line);
    const mine = this.#aboutMyBattle(line) && !SCRIPT_TAGS.has(line.command);
    if (LOGGED.has(line.command) || mine) {
      this.#log(`< ${line.command} ${line.args}`);
    }
    const event = this.battles.apply(line, Date.now());
    if (event) this.#events.push(event);
    this.#track(line);
    this.people.apply(line);
    if (line.command === "REQUESTBATTLESTATUS") {
      this.#connection.send(`MYBATTLESTATUS ${this.#myStatus}`);
    }
  }

  // Who is online, and what was said to us or in our battle.
  #track(line: Line): void {
    if (line.command === "ADDUSER") this.#users.add(parseUser(line.args).name);
    if (line.command === "CLIENTBATTLESTATUS") {
      const { user, status } = parseClientBattleStatus(line.args);
      this.#statusOf.set(user, status);
    }
    if (line.command === "REMOVEUSER") this.#users.delete(line.args.trim());
    if (line.command === "SAIDPRIVATE")
      this.#said.push({ kind: "private", ...parseSaid(line.args) });
    if (line.command === "SAIDBATTLE" || line.command === "SAIDBATTLEEX")
      this.#said.push({ kind: "battle", ...parseSaid(line.args) });
  }
}
