// What the bridge tells the page of a battle: only what the lobby knows. The lobby names the
// battle's title, map, game version, host, spectators and slots, not who plays (the legacy protocol
// lists no users of a battle at login) and not when a battle started unless we saw it start.

import { type BattleView, playerRefusal, refusal, type SpectateFilter } from "../lobby/battles.ts";

export interface BattleSummary {
  id: number;
  title: string;
  map: string;
  game: string;
  engine: string; // the engine version the battle runs
  host: string;
  slots: number;
  spectators: number;
  // Seconds since we saw the battle start; absent when it was running before we logged in.
  gameSeconds?: number;
  running: boolean;
  joinable: boolean; // as a spectator (a running battle)
  reason?: string; // why not
  passworded: boolean;
  playerJoinable: boolean; // as a player (a room not yet started)
  playerReason?: string; // why not
  ours?: boolean; // our own room (we know the password)
}

export function summarize(battle: BattleView, filter: SpectateFilter, now: number): BattleSummary {
  const reason = refusal(battle, filter);
  const playerReason = playerRefusal(battle, filter);
  return {
    id: battle.id,
    title: battle.title,
    map: battle.mapName,
    game: battle.gameName,
    engine: battle.engineVersion,
    host: battle.founder,
    slots: battle.maxPlayers,
    spectators: battle.spectatorCount,
    ...(battle.startedAt === undefined
      ? {}
      : { gameSeconds: Math.max(0, Math.round((now - battle.startedAt) / 1000)) }),
    running: battle.running,
    joinable: reason === undefined,
    ...(reason === undefined ? {} : { reason }),
    passworded: battle.passworded,
    playerJoinable: playerReason === undefined,
    ...(playerReason === undefined ? {} : { playerReason }),
  };
}

// The rooms not yet started (BAR's lobby tells nobody outside a room who plays in it, so empty
// rooms are among them), with `ours` (a room of our own) first, then those a player
// may join, then the most spectators.
export function openRooms(
  battles: BattleView[],
  filter: SpectateFilter,
  now: number,
  ours?: number,
): BattleSummary[] {
  const first = (b: BattleSummary) => [
    Number(b.ours === true),
    Number(b.playerJoinable),
    b.spectators,
  ];
  return battles
    .filter((battle) => !battle.running)
    .map((battle) => ({
      ...summarize(battle, filter, now),
      ...(battle.id === ours ? { ours: true } : {}),
    }))
    .sort((a, b) => {
      const [x, y] = [first(a), first(b)];
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || a.id - b.id;
    });
}

// The running battles: those a spectator may join first, each group with the longest game first
// (a game of unknown length after the known ones).
export function runningBattles(
  battles: BattleView[],
  filter: SpectateFilter,
  now: number,
): BattleSummary[] {
  return battles
    .filter((battle) => battle.running)
    .map((battle) => summarize(battle, filter, now))
    .sort(
      (a, b) =>
        Number(b.joinable) - Number(a.joinable) ||
        (b.gameSeconds ?? -1) - (a.gameSeconds ?? -1) ||
        a.id - b.id,
    );
}

// What the page lists: the running battles, then the rooms not yet started (runningBattles,
// openRooms).
export function listedBattles(
  battles: BattleView[],
  filter: SpectateFilter,
  now: number,
  ours?: number,
): BattleSummary[] {
  return [...runningBattles(battles, filter, now), ...openRooms(battles, filter, now, ours)];
}
