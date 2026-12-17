// The replay's players: the player table changes as a game goes on (a player
// who resigns or loses becomes a spectator; a name is known only once its
// player joined), so each player's latest entry is kept, and one who played at
// any frame stays a player.
import type { PlayerInfo } from "../../../../renderer/ts/scene/src/reader/team-records.ts";

/** Adds one frame's player table to `seen` (by id). */
export function notePlayers(seen: Map<number, PlayerInfo>, table: PlayerInfo[] | null): void {
  for (const player of table ?? []) {
    const played = seen.get(player.id)?.spectator === false;
    seen.set(player.id, played ? { ...player, spectator: false } : player);
  }
}
