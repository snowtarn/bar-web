// The coverage view toggle, BAR's `togglelos`: the renderer tints the ground and minimap by what the
// team sees and its radar covers. Off by default. Jammers are minimap discs, not tinted.

import { feature } from "./manifest.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";

const NAME = "coverageview";

function create({ viewer }) {
  const settings = sharedRangeSettings();
  const apply = () => {
    viewer.coverageView = settings.isOn(NAME);
  };
  settings.onChange((name) => name === NAME && apply());
  apply();
  return {
    actions: { togglelos: () => settings.set(NAME, !settings.isOn(NAME)) },
    report: () => ({ on: settings.isOn(NAME) }),
    stop() {
      viewer.coverageView = false;
    },
  };
}

export const coverageView = feature({
  id: "coverage-view",
  modes: ["replay", "recorded", "skirmish", "scenario"],
  devices: ["desktop"],
  actions: ["togglelos"],
  parts: ["overlay", "settings"],
  create,
});
