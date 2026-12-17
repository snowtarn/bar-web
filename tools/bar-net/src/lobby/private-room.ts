// A private room of ours on BAR's autohosts, set up as BAR's lobby (BYAR-Chobby's
// battle_list_window.lua, "Passworded private battle") does it, and with nothing more:
//
//   1. a private message "!privatehost" to a cluster manager (Host[EU1], ...), which starts a
//      passworded instance for us and answers with its name and password;
//   2. JOINBATTLE with that password as a player, then "!boss <us>" in the battle room;
//   3. ADDBOT of a Lua AI (SimpleAI runs synced inside the game: no player's client hosts it);
//   4. our ready status (the autohost refuses to start with a player not ready; it clears the flag
//      when it moves us to a team), "!cv start" (BAR's lobby starts a battle so);
//   5. once our engine has left: "!stop" if the game still runs (so the autohost frees the room).
//
// These steps need only a session (no files, no processes), so that both Node's commands
// (vs-ai.ts) and a page (../web/page-lobby.ts) run them.

import type { BattleView } from "./battles.ts";
import type { Context } from "./lobby-context.ts";
import {
  battleStatus,
  type PrivateInstance,
  parseSaid,
  privateHostAnswer,
  startScript,
  withReady,
} from "./protocol.ts";

// Where a room's name and password are kept for a later attempt: the manager gives the password
// only once, and names the same room again while it lives.
export interface RoomKeeper {
  save(room: PrivateInstance): void;
  load(): PrivateInstance | undefined;
}

// What a private game against an AI is set up with.
export interface RoomOptions {
  manager: string; // the cluster manager to ask, e.g. Host[EU1]
  engineVersion: string;
  ai: string; // the AI's short name as the game lists it (SimpleAI, BARb)
  prepare?: (battle: BattleView) => Promise<void>; // before the join: the battle's content
  keeper?: RoomKeeper;
}

// A room of ours, joined, with the AI in it and our ready status set: the battle, and our
// script password (scrubbed from the logs).
export interface GameRoom {
  battle: BattleView;
  scriptPassword: string;
}

export const PLAYER_STATUS = battleStatus({ ready: true, team: 0, ally: 0, player: true });
export const AI_STATUS = battleStatus({ ready: true, team: 1, ally: 1, player: true });
const PLAYER_COLOR = 0x0000ff; // the lobby's colours are 0xBBGGRR: red
const AI_COLOR = 0xff0000; // blue

const ANSWER_WAIT_MS = 60_000;
const ROOM_WAIT_MS = 150_000; // BAR's lobby waits 30 s, then 90 s more once the manager answered
const START_WAIT_MS = 60_000;
const GREETING_WAIT_MS = 15_000; // the autohost greets a joiner about a second after the join
const BOSS_WAIT_MS = 10_000;
export const STOP_AFTER_MS = 20_000; // the autohost sees the game end once our client has gone

// Steps 1 to 3 and our ready status: the room, joined, with the AI in it and nobody else.
export async function hostRoom(context: Context, options: RoomOptions): Promise<GameRoom> {
  const room = await askForRoom(context, options.manager, options.keeper);
  const battle = await waitForRoom(context, room.instance, options.engineVersion);
  await options.prepare?.(battle);
  const scriptPassword = await joinRoom(context, battle, room.password ?? "empty", options.ai);
  if (strangers(context, battle).length > 0) throw new Error("someone else is in the room");
  await readyUp(context);
  return { battle, scriptPassword };
}

// Our client's start script for the room's game server.
export function clientScript(context: Context, { battle, scriptPassword }: GameRoom): string {
  return startScript(battle, context.user, scriptPassword);
}

// Step 1: the manager's answer; its password is scrubbed from the logs before they show it.
export async function askForRoom(
  context: Context,
  manager: string,
  keeper?: RoomKeeper,
): Promise<PrivateInstance> {
  if (!context.session.users().includes(manager)) throw new Error(`${manager} is not online`);
  context.session.onLine((line) => {
    if (line.command !== "SAIDPRIVATE") return;
    const password = privateHostAnswer(parseSaid(line.args).message)?.password;
    if (password) context.scrubber.add(password);
  });
  context.session.sayPrivate(manager, "!privatehost");
  context.event("asked-for-room", { manager });
  const said = await context.session.nextSaid(
    ANSWER_WAIT_MS,
    (s) => s.kind === "private" && s.user === manager && privateHostAnswer(s.message) !== undefined,
  );
  const answer = said && privateHostAnswer(said.message);
  if (!answer) throw new Error(`no answer from ${manager}`);
  context.event("room-answer", { instance: answer.instance, again: !answer.password });
  if (answer.password) {
    keeper?.save(answer);
    return answer;
  }
  // Without its password BAR's lobby joins as one who was in the room before, which the server
  // lets back in (BYAR-Chobby's comment on its private battles).
  const kept = keeper?.load();
  if (kept?.instance !== answer.instance || !kept.password) return answer;
  context.scrubber.add(kept.password);
  return kept;
}

// The instance's battle, once it is open.
export async function waitForRoom(
  context: Context,
  instance: string,
  engineVersion: string,
): Promise<BattleView> {
  const deadline = Date.now() + ROOM_WAIT_MS;
  while (Date.now() < deadline) {
    const battle = context.session.battles.list().find((b) => b.founder === instance);
    if (battle) {
      context.event("room-open", { battle: battle.id, map: battle.mapName, game: battle.gameName });
      if (battle.engineVersion !== engineVersion)
        throw new Error(`the room runs engine ${battle.engineVersion}, not ${engineVersion}`);
      if (!battle.passworded) throw new Error("the room has no password");
      return battle;
    }
    await context.session.idle(1_000);
  }
  throw new Error(`${instance} did not open a battle in time`);
}

// Steps 2 and 3; resolves with our script password (scrubbed from the logs).
async function joinRoom(
  context: Context,
  battle: BattleView,
  password: string,
  ai: string,
): Promise<string> {
  const { session } = context;
  const scriptPassword = await session.joinAsPlayer(
    battle.id,
    password,
    PLAYER_STATUS,
    PLAYER_COLOR,
  );
  context.scrubber.add(scriptPassword);
  context.event("joined", { battle: battle.id });
  await session.idle(1_000);
  await claimRoom(context);
  session.addBot(`${ai}1`, AI_STATUS, AI_COLOR, ai);
  context.event("added-ai", { ai });
  await session.idle(2_000);
  return scriptPassword;
}

// In a room of ours that we have joined: "!boss <us>", as BAR's lobby says in its private rooms,
// once the autohost has greeted us (asked before it has seen us join, it answers "not allowed in
// current context"). As its boss we turn the autohost's autobalance off (Chobby's room setting,
// "!autobalance off"): it would move the players and AIs the owner places; with `preset`, that
// preset ("!preset custom" in a public room, as BAR's lobby says). Resolves with whether the
// autohost made us its boss.
export async function claimRoom(
  context: Context,
  { preset }: { preset?: string } = {},
): Promise<boolean> {
  const greeted = await hostLine(
    context,
    0,
    (text) => text.startsWith(`Hi ${context.user}!`),
    GREETING_WAIT_MS,
  );
  const since = context.session.room()?.said() ?? 0;
  sayQuietly(context, `!boss ${context.user}`);
  const answer = await hostLine(context, since, (text) => BOSS_ANSWER.test(text), BOSS_WAIT_MS);
  const boss = /boss mode enabled/i.test(answer ?? "");
  if (boss && preset) sayQuietly(context, `!preset ${preset}`);
  if (boss) sayQuietly(context, "!autobalance off");
  context.event("claimed", { greeted: greeted !== null, boss });
  return boss;
}

// A command of ours in the room, which its chat does not show (room.ts quietly).
function sayQuietly(context: Context, text: string): void {
  context.session.room()?.quietly(text);
  context.session.sayBattle(text);
}

const BOSS_ANSWER = /boss mode enabled|not allowed|you are already/i;

// The text of the first line the room's autohost says after line `since` that `wanted` accepts,
// or null when none comes within `ms`.
export async function hostLine(
  context: Context,
  since: number,
  wanted: (text: string) => boolean,
  ms: number,
): Promise<string | null> {
  const deadline = Date.now() + ms;
  for (;;) {
    const lines = context.session.room()?.linesSince(since) ?? [];
    const found = lines.find((line) => line.host && wanted(line.text));
    if (found) return found.text;
    if (Date.now() >= deadline) return null;
    await context.session.idle(250);
  }
}

// Ready, on whatever team the autohost has put us.
async function readyUp(context: Context): Promise<void> {
  const status = context.session.myBattleStatus();
  if (status === undefined) throw new Error("the server has not told us our battle status");
  context.session.setBattleStatus(withReady(status), PLAYER_COLOR);
  context.event("ready");
  await context.session.idle(1_000);
}

// Users in the room other than its autohost and us.
export function strangers(context: Context, battle: BattleView): string[] {
  const now = context.session.battles.get(battle.id);
  return (now?.users ?? []).filter((user) => user !== battle.founder && user !== context.user);
}

// Step 4: asks for the start and waits until the autohost is in game.
export async function startGame(context: Context, battle: BattleView): Promise<void> {
  context.session.sayBattle("!cv start");
  context.event("asked-to-start");
  const deadline = Date.now() + START_WAIT_MS;
  while (Date.now() < deadline) {
    if (context.session.battles.get(battle.id)?.running) {
      context.event("started", { battle: battle.id });
      return;
    }
    await context.session.idle(500);
  }
  throw new Error("the autohost did not start the game (the lobby's log has its answers)");
}

// Step 5: the autohost frees the room once its game has ended.
export async function stopIfRunning(context: Context, battle: BattleView, afterMs: number) {
  await context.session.idle(afterMs);
  if (!context.session.battles.get(battle.id)?.running) return;
  context.session.sayBattle("!stop");
  context.event("asked-to-stop");
  await context.session.idle(5_000);
}
