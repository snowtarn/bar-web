// A public room of ours on BAR's autohosts (no password, listed for everyone), found as BAR's
// lobby finds one (BYAR-Chobby's battle_list_window.lua, its host window without "Passworded
// private battle"): an empty room of a cluster manager's instances, which the page then joins as a
// player and claims ("!boss", private-room.ts claimRoom; then "!preset custom", as BAR's lobby).

import type { BattleView } from "./battles.ts";
import type { Context } from "./lobby-context.ts";

// The first room of `manager`'s instances (founders "Host[EU1][...]") that nobody is in yet, not
// running, without a password, not locked, on `engineVersion`; undefined when there is none.
// Nobody: no user but its autohost, and no spectator but the autohost (BAR's lobby lists no users
// of others' rooms to us, so the count is what tells, as BYAR-Chobby's battle list's
// "spectatorCount == 1"; players it does not count, so the claim may still find one).
export function emptyPublicRoom(
  battles: readonly BattleView[],
  manager: string,
  engineVersion: string,
): BattleView | undefined {
  return battles.find(
    (b) =>
      b.founder.startsWith(`${manager}[`) &&
      b.users.length === 1 && // only its autohost
      b.spectatorCount <= 1 &&
      !b.running &&
      !b.passworded &&
      !b.locked &&
      b.engineVersion === engineVersion,
  );
}

// The public room to open, from the battles the lobby lists now; throws when there is none.
export function findPublicRoom(
  context: Context,
  manager: string,
  engineVersion: string,
): BattleView {
  const battle = emptyPublicRoom(context.session.battles.list(), manager, engineVersion);
  if (!battle) throw new Error(`no empty public room on ${manager} now: try again soon`);
  context.event("room-open", { battle: battle.id, map: battle.mapName, public: true });
  return battle;
}
