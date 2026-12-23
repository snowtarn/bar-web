// The red edge of the screen while the player's commander is hurt out of view, as BAR's Commander Hurt
// Vignette widget shows it (luaui/Widgets/gui_commanderhurt.lua).

import { feature } from "./manifest.mjs";
import { pollEvery } from "./polling.mjs";
import { screenPoint } from "./screen-point.mjs";

const POLL_MS = 100;
const FADE_MS = 1550;
// Less than this share of a commander's health is not worth a warning, BAR's is 3 of about 3700.
const SCRATCH = 0.0008;

const EDGE = {
  position: "absolute",
  inset: "0",
  zIndex: 1,
  pointerEvents: "none",
  opacity: "0",
  boxShadow: "inset 0 0 24vmin rgb(255 0 0 / 0.5)",
};

/** Tells, each time it is asked, whether a commander of `team` that is out of view lost health since. */
export function hurtWatch({ units, unitDefs, team, inView }) {
  let before = new Map();
  return () => {
    const now = new Map();
    let hurt = false;
    for (const id of units.ids()) {
      if (units.team(id) !== team || !unitDefs()[units.def(id)]?.commander) continue;
      const health = units.health(id);
      now.set(id, health);
      const lost = (before.get(id) ?? health) - health;
      hurt ||= lost > SCRATCH && !inView(units.position(id));
    }
    before = now;
    return hurt;
  };
}

function edgeOver(root) {
  const edge = (root.ownerDocument ?? document).createElement("div");
  edge.className = "commander-hurt";
  Object.assign(edge.style, EDGE);
  root.append(edge);
  return edge;
}

function create({ viewer, canvas, root, playerTeam }) {
  const edge = edgeOver(root);
  const hurt = hurtWatch({
    units: viewer.units,
    unitDefs: () => viewer.unitDefs,
    team: playerTeam,
    inView: (place) =>
      screenPoint(viewer.viewProjection, place, canvas.clientWidth, canvas.clientHeight) !== null,
  });
  let shown = 0;
  let fading = null;
  const stopPolling = pollEvery(POLL_MS, async () => {
    if (!hurt()) return;
    shown++;
    fading?.cancel();
    fading = edge.animate([{ opacity: 1 }, { opacity: 0 }], FADE_MS);
  });
  return {
    report: () => ({ shown }),
    stop() {
      stopPolling();
      edge.remove();
    },
  };
}

export const commanderHurt = feature({
  id: "commander-hurt",
  modes: ["skirmish"],
  devices: ["desktop", "phone"],
  parts: ["overlay"],
  create,
});
