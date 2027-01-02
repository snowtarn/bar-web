// The demo page's stand-ins for the HUD (hud.mjs makes these from a running
// game): a minimap and an info panel (the player overview is the
// interface's own, from the made-up world), with the same
// ids and classes, so the interface places them as it places the real ones.

import { eventsFromGex } from "../../../../pages/player/data/gex-events.mjs";
import { gexSample } from "../../../../pages/player/data/gex-sample.mjs";
import { mountEndCard } from "../../../../pages/player/parts/end/panel.mjs";
import { mountEvents } from "../../../../pages/player/parts/events/panel.mjs";
import { mountInterface } from "../../../../pages/player/ui/interface.mjs";
import { element } from "../../../../pages/ui/dom.mjs";
import { fakeConnection } from "./fake-connection.mjs";
import { fakeCameras, fakeSound, fakeStats, fakeTransport, fakeWorld } from "./fake-data.mjs";

function standInHud(root) {
  const minimap = element("div", { id: "minimap", className: "hud" });
  const info = element("div", {
    id: "info",
    className: "hud",
    textContent: "Unit: Pawn · Health 80%",
  });
  root.append(minimap, info);
  return { minimap: standInMinimap(minimap), select: () => {} };
}

// Places and shows the stand-in as minimap-panel.mjs does the real one.
function standInMinimap(e) {
  return {
    element: e,
    get visible() {
      return !e.hidden;
    },
    get rect() {
      return e.getBoundingClientRect();
    },
    place({ x, y, size }) {
      Object.assign(e.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${size}px`,
        height: `${size}px`,
      });
    },
    show(on) {
      e.hidden = !on;
    },
  };
}

const CREDIT = { name: "a made-up game", url: "https://example.com/" };

// What the watch page's end card offers (watch/site-source.mjs).
const AROUND = {
  pages: [{ label: "All replays", href: "#replays" }],
  findNext: async () => ({ id: "next", href: "#next", map: "Isidis", size: "1v1", durationS: 461 }),
};

const fakeEvents = (minutes, players) =>
  eventsFromGex(gexSample({ minutes, players }), { credit: CREDIT });

export async function demo(root, params) {
  const minutes = Number(params.get("minutes") ?? 20);
  const players = Number(params.get("players") ?? 2);
  const stats = fakeStats(minutes);
  const world = fakeWorld(players);
  const hud = standInHud(root);
  const transport = fakeTransport(stats);
  const sound = fakeSound();
  if (params.has("connection"))
    transport.connection = fakeConnection(params.get("connection"), stats);
  const ui = mountInterface(root, { transport, world: () => world, hud, stats, sound });
  if (params.get("view") === "1") ui.ctx.connection?.view.show(true);
  ui.setStats(stats);
  ui.setCameras(fakeCameras(stats));
  if (params.has("events"))
    mountEvents(ui.ctx.parts.player("events"), fakeEvents(minutes, players));
  mountEndCard(ui.ctx.parts.player("end"), AROUND);
  document.documentElement.setAttribute("data-has-selection", "");
  globalThis.demoUi = ui; // for the browser tests
  await ui.ctx.ready;
  return { ready: true, layout: ui.ctx.layout };
}
