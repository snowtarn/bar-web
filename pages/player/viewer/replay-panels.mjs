// BAR's own panels on the engine viewer's replays (top bar, info panel, players list, tooltips,
// music player), drawn from what LuaUI records (player/barui/). A replay has no orders, so no
// order or build menu; chat and settings are the interface's.

import { CommandChannel, UiChannelReader } from "../../../renderer/ts/scene/dist/index.js";
import { barui } from "../barui/barui.mjs";
import { attachHost, createHost } from "../features/host.mjs";
import { overlayContext } from "../features/overlays.mjs";
import { sameSelection } from "../features/selection.mjs";
import { createViewLink } from "./view-link.mjs";

// The admitted panels (luaui-barui.mjs) a replay shows.
export const REPLAY_PANELS = [
  "gui_top_bar.lua",
  "gui_info.lua",
  "gui_tooltip.lua",
  "gui_advplayerslist.lua",
  "gui_advplayerslist_music_new.lua",
];

// A live battle on a phone held sideways: only BAR's info panel. The interface's own overview and
// chat view stand in for the players list, top bar and chat.
export const PHONE_LIVE_PANELS = ["gui_info.lua"];

// The panels a viewer admits (`phone`: ui/layout.mjs).
export function panelsOf({ live, phone }) {
  return live && phone ? PHONE_LIVE_PANELS : REPLAY_PANELS;
}

export const showsBarPlayers = (panels) => panels.includes("gui_advplayerslist.lua");

// BAR's panels, but not on a touch screen (`coarse`): their cost and size are not settled.
export const replayLuaUI = ({ coarse }) => (coarse ? "stub" : "barui");

// The room the page's bottom bar takes (--bar-space), watched through a probe element.
function barInset(root) {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;left:0;bottom:0;width:0;height:var(--bar-space);visibility:hidden;pointer-events:none";
  root.append(probe);
  return {
    bottom: () => probe.offsetHeight,
    watch(changed) {
      const watching = new ResizeObserver(changed);
      watching.observe(probe);
      return () => watching.disconnect();
    },
    stop: () => probe.remove(),
  };
}

// BAR's team switch and the interface's fog view (view-link.mjs): {engineTeam(team), tick()}.
function linkViews({ viewer, channel, uiContext }) {
  let link = null;
  const page = (ctx) => ({
    fog: () => ctx.wantedView ?? -1,
    setFog: (allyTeam) => ctx.setView(allyTeam),
    allyTeamOf: (team) => viewer.teams[team]?.allyTeam,
    firstTeamOf: (allyTeam) =>
      ctx.world?.().teams.find((t) => t.allyTeam === allyTeam && t.present && !t.gaia)?.id,
  });
  const ready = () => {
    const ctx = uiContext();
    if (ctx && !link)
      link = createViewLink({
        page: page(ctx),
        send: (team) => channel.action([`specteam ${team}`]),
      });
    return link;
  };
  return {
    engineTeam: (team) => ready()?.engineTeam(team),
    tick: () => ready()?.tick(),
  };
}

// Hands the engine the page's selection (the interface's selection is the renderer's) when it changes; `each()` runs every frame.
function shareSelection(viewer, channel, each) {
  let sent = [];
  let frame = 0;
  const follow = () => {
    if (!sameSelection(viewer.selection, sent) && channel.select([...viewer.selection]))
      sent = [...viewer.selection];
    each();
    frame = requestAnimationFrame(follow);
  };
  frame = requestAnimationFrame(follow);
  return () => cancelAnimationFrame(frame);
}

// Runs the panels on `canvas`: {host, stop()}. Callbacks: `onPause` (barui "Z" line), `onServerFrame` ("G"),
// `onGameOver` ("O"), `onMusic` (the stream BAR's music widget asks for).
export function startReplayPanels({
  viewer,
  memory,
  engine,
  canvas,
  read,
  root = document.body,
  device = "desktop",
  uiContext = () => undefined,
  onPause = () => {},
  onServerFrame = () => {},
  onGameOver = () => {},
  onMusic = () => {},
}) {
  const inset = barInset(root);
  const channel = new CommandChannel(memory.buffer, engine.commands);
  const views = linkViews({ viewer, channel, uiContext });
  const context = {
    ...overlayContext({ viewer, canvas, root, read, mapMetal: null }),
    channel,
    ui: new UiChannelReader(memory.buffer, engine.ui),
    inset,
    onViewedTeam: views.engineTeam,
    onPause,
    onServerFrame,
    onGameOver,
    onMusic,
  };
  const host = createHost([barui], { mode: "replay", device, offers: ["uiPanels"] }, context);
  const detach = attachHost(host, canvas);
  const stopSharing = shareSelection(viewer, channel, views.tick);
  return {
    host,
    channel, // lines to LuaUI (music-player.mjs)
    stop() {
      detach();
      stopSharing();
      host.stop();
      inset.stop();
    },
  };
}
