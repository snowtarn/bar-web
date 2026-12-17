// The minimap's size as BAR's (minimap-size-model.mjs). Checked twice a second, as BAR's top bar,
// which limits it, draws late and follows the window.

import { feature } from "./manifest.mjs";
import {
  barMinimapSize,
  minimapSettings as defaultSettings,
  leftOfPanel,
} from "./minimap-size-model.mjs";

const TOP_BAR = "gui_top_bar.lua";
const CHECK_MS = 500;

function create({ viewer, canvas, host, minimap = null, minimapSettings = defaultSettings() }) {
  if (!minimap) return {};
  const map = viewer.mapSize();
  let last = 0;
  const check = () => {
    const view = { width: canvas.clientWidth, height: canvas.clientHeight };
    const topbarLeft = leftOfPanel(host.part("barui")?.pictures() ?? [], TOP_BAR);
    const { width, height } = barMinimapSize({
      view,
      map,
      maxHeight: minimapSettings.maxHeight,
      topbarLeft,
    });
    const size = Math.max(width, height);
    if (size === last || size <= 0) return;
    last = size;
    minimap.place({ size });
  };
  check();
  const timer = setInterval(check, CHECK_MS);
  return { check, stop: () => clearInterval(timer), report: () => ({ size: last }) };
}

export const minimapSize = feature({
  id: "minimap-size",
  modes: ["skirmish", "scenario"],
  devices: ["desktop"],
  needs: ["uiPanels"],
  priority: 0,
  create,
});
