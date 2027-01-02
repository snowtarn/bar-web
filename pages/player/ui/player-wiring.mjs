// The player overview on the page, its controls applied by the toggle rule (toggle.mjs); fog and
// camera controls go to the one fog and camera state (camera-fog-wiring.mjs).

import { track } from "../../usage/track.mjs";
import { mountPlayerView } from "./player-view.mjs";
import { playerOverview } from "./player-view-model.mjs";

/** The players as the overview shows them, in the chosen fog. */
export function overviewOf(ctx, tables = ctx.world()) {
  const world = {
    ...tables,
    statistics: ctx.viewer?.teamStatistics?.() ?? null,
    cameras: ctx.cameras,
  };
  return playerOverview(world, ctx.wantedView);
}

function expand(ctx, team) {
  ctx.players.expanded = ctx.players.expanded === team ? null : team;
  if (ctx.players.expanded === null) ctx.undo?.drop("expand");
  else {
    track("player_row", { slot: team });
    ctx.undo?.push("expand", () => expand(ctx, team));
  }
  updatePlayers(ctx);
}

export function mountPlayers(root, ctx) {
  ctx.players = { expanded: null };
  ctx.playerView = mountPlayerView(root, {
    expand: (team) => expand(ctx, team),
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

export function updatePlayers(ctx) {
  if (!ctx.playerView) return;
  const world = ctx.world();
  ctx.playerView.update(overviewOf(ctx, world), {
    expanded: ctx.players.expanded,
    followed: ctx.followed,
    shown: ctx.resources.on,
    asked: ctx.resources.asked,
    frame: world.states?.frame ?? 0,
    wind: ctx.windKnown ? world.states?.windSpeed : null,
    viewer: ctx.viewer,
  });
}
