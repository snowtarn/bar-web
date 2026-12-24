// All of what a viewer sees of a replay at one moment, for a page that reloads by itself and goes
// on as if nothing had happened (watch/graphics-recovery.mjs). Settings are not in it: the device
// keeps them (shared/settings-store.mjs).
//   moment: {frame, camera, view, paused, speed, shown: {panels, chat, spoilers, rotate, ...}}

const openPanels = (panels) =>
  Object.fromEntries(Object.entries(panels).map(([name, panel]) => [name, panel.open]));

// `camera`: null for the whole map.
export function momentOf(ctx, camera) {
  return {
    frame: ctx.transport.frame(),
    camera,
    view: ctx.cameraFog.state,
    paused: ctx.transport.paused(),
    speed: ctx.wantedSpeed ?? ctx.transport.speed(),
    shown: {
      panels: openPanels(ctx.panels),
      chat: ctx.chat.open,
      spoilers: ctx.settings.spoilers,
      rotate: ctx.settings.rotate,
      player: ctx.players.expanded,
      selection: [...(ctx.viewer?.selection ?? [])],
    },
  };
}

export function restoreShown(ctx, { panels, chat, spoilers, rotate, player, selection }) {
  for (const [name, open] of Object.entries(panels)) ctx.panels[name]?.set(open);
  ctx.chat.set(chat);
  Object.assign(ctx.settings, { spoilers, rotate });
  ctx.bar.setSpoilers(spoilers);
  if (ctx.touch) ctx.touch.rotates = rotate;
  ctx.players.expanded = player;
  ctx.hud?.select(selection);
  ctx.refillMenu();
}
