// The player overview on the page, its controls applied by the toggle rule (toggle.mjs); fog and
// camera controls go to the one fog and camera state (camera-fog-wiring.mjs).

import { track } from "../../usage/track.mjs";
import { mountPlayerView } from "./player-view.mjs";
import { playerOverview } from "./player-view-model.mjs";

/** The players as the overview shows them, in the chosen fog. */
export function overviewOf(ctx) {
  const world = {
    ...ctx.world(),
    statistics: ctx.viewer?.teamStatistics?.() ?? null,
    cameras: ctx.cameras,
  };
  return playerOverview(world, ctx.wantedView);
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

export function mountPlayers(ctx) {
  ctx.players = { expanded: null };
  const place = ctx.parts.places.make("corner", "players", { title: "Players", icon: "players" });
  ctx.playerView = mountPlayerView(place, {
    expand: (team) => choosePlayer(ctx, ctx.players.expanded === team ? null : team),
    view: (allyTeam) => ctx.chooseFog(allyTeam),
    camera: (row) => ctx.chooseCamera(row.cameraPlayer),
    fog: () => ctx.toggleFog(),
  });
  return ctx.playerView;
}

// With BAR's players list shown the overview goes, so the game has one list of its players.
export function leavePlayersToBar(ctx) {
  ctx.panels?.players.set(false);
  if (ctx.playerView) ctx.playerView.view.hidden = true;
  ctx.refillMenu?.(); // the setting of the resource bars goes with them
}

/** Draws the players anew, and tells the parts (parts/host.mjs) what has changed. */
export function updatePlayers(ctx) {
  if (!ctx.playerView) return;
  const overview = overviewOf(ctx);
  ctx.playerView.update(overview, {
    expanded: ctx.players.expanded,
    followed: ctx.followed,
  });
  ctx.resourceBars.show(ctx.resources.on && !ctx.playerView.view.hidden);
  ctx.parts.tell(overview);
}
