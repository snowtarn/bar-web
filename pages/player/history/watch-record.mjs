// The record of a battle watched live (game-log.mjs).

import { newGameId } from "../skirmish/game-record.mjs";
import { framedLobby } from "../spectate/handover.mjs";
import { playerNameOf } from "../spectate/sync-warning.mjs";
import { factsOfRoom, keepGame } from "./game-log.mjs";
import { gameStore } from "./game-store.mjs";

export function watchFacts({ script, battle }, people, id = newGameId()) {
  return {
    id,
    mode: "watch",
    battle: people?.battle ?? null,
    engine: battle.engine ?? null,
    ...factsOfRoom(people, battle, playerNameOf(script)),
  };
}

// `run`: the viewer's run, read for the game's time and its log.
export function keepWatched(run, handover) {
  const facts = watchFacts(handover, framedLobby()?.room());
  const now = () => ({
    frame: run.gameFrame?.() ?? 0,
    desync: Boolean(run.sync.error()),
  });
  const kept = keepGame(gameStore(), facts, now);
  run.logListeners ??= [];
  run.logListeners.push(kept.lines);
  return kept;
}
