// Who plays, and the player chosen in the list of them (parts/players), on the page.

import { track } from "../../usage/track.mjs";
import { playerOverview } from "./player-overview.mjs";

export function overviewOf(ctx) {
  return playerOverview({
    ...ctx.world(),
    statistics: ctx.viewer?.teamStatistics?.() ?? null,
    cameras: ctx.cameras,
  });
}

/** Opens the details of `team` in the list, null closes them. */
export function choosePlayer(ctx, team) {
  ctx.players.expanded = team;
  if (team === null) ctx.undo?.drop("expand");
  else {
    track("player_row", { slot: team });
    ctx.undo?.push("expand", () => choosePlayer(ctx, null));
  }
  updatePlayers(ctx);
}

// With BAR's players list shown ours goes, so the game has one list of its players, and the
// resource bars and their setting go with it.
export function leavePlayersToBar(ctx) {
  ctx.panels.players.set(false);
  ctx.players.shown = false;
  updatePlayers(ctx);
  ctx.refillMenu();
}

/** Tells the parts (parts/host.mjs) what has changed. */
export function updatePlayers(ctx) {
  ctx.playerList.show(ctx.players.shown);
  ctx.resourceBars.show(ctx.players.shown && ctx.resources.on);
  ctx.parts.tell(overviewOf(ctx));
}
