// Joining a battle room as a player, as BAR's lobby does when a player clicks a room that has not
// started: JOINBATTLE (with the room's password when it has one) and our battle status as a
// player, not ready; the autohost then balances the teams (it may move us, or make us a
// spectator when the room is full). In the room we may set our ready flag and ask for the start
// ("!cv start", a vote of the room's players, as BAR's lobby's Start button). When the autohost
// goes in game, our engine joins its game server with the client start script. Nothing else is
// said in the room but what the user types in its chat (session.ts sayBattle).

import type { BattleView } from "./battles.ts";
import type { Context } from "./lobby-context.ts";
import { battleStatus, readStatus, SPECTATOR_STATUS, withoutReady, withReady } from "./protocol.ts";

export const JOIN_STATUS = battleStatus({ ready: false, team: 0, ally: 0, player: true });
const COLOR = 0x00a0ff; // 0xBBGGRR: orange

// Where we are in the room, as the server last told it.
export interface RoomView {
  players: number; // users in the room less its spectators
  ready: boolean;
  player: boolean; // false: the autohost made us a spectator
  team?: number;
}

// Joins the room as a player (or a spectator); resolves with our script password (scrubbed from
// the logs).
export async function joinAsPlayer(
  context: Context,
  battle: BattleView,
  password: string | undefined,
  { spectator = false }: { spectator?: boolean } = {},
): Promise<string> {
  if (password) context.scrubber.add(password);
  const scriptPassword = await context.session.joinAsPlayer(
    battle.id,
    password ?? "empty",
    spectator ? SPECTATOR_STATUS : JOIN_STATUS,
    COLOR,
  );
  context.scrubber.add(scriptPassword);
  context.event(spectator ? "joined-as-spectator" : "joined-as-player", { battle: battle.id });
  return scriptPassword;
}

export function roomView(context: Context, battle: BattleView): RoomView {
  const now = context.session.battles.get(battle.id) ?? battle;
  const status = context.session.myBattleStatus();
  const mine = status === undefined ? undefined : readStatus(status);
  return {
    players: Math.max(0, now.users.length - now.spectatorCount),
    ready: mine?.ready ?? false,
    player: mine?.player ?? true,
    ...(mine?.player ? { team: mine.team } : {}),
  };
}

// Our ready flag, on whatever team the autohost has put us.
export function setReady(context: Context, ready: boolean): void {
  const status = context.session.myBattleStatus() ?? Number(JOIN_STATUS);
  context.session.setBattleStatus(ready ? withReady(status) : withoutReady(status), COLOR);
  context.event(ready ? "ready" : "not-ready");
}

// Asks the room to start, as BAR's lobby's Start button does.
export function askToStart(context: Context): void {
  context.session.sayBattle("!cv start");
  context.event("asked-to-start");
}
