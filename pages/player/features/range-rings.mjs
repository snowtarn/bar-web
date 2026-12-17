// Range rings feature: attack and sensor rings of the selected units and defence rings, drawn by
// the renderer (renderer overlays/range-rings.ts), remade four times a second.
// (BAR gui_attackrange_gl4.lua, gui_defenserange_gl4.lua, gui_sensor_ranges_*.lua). Left out:
// build range, height-boosted cannon rings, fire arcs, cursor rings, the fill inside the union.

import { feature } from "./manifest.mjs";
import { mergeRings } from "./range-merge.mjs";
import { defenceRingsOf, onMap, selectedRings } from "./range-model.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";
import { engineSources, guessedSources, worldOf } from "./range-sources.mjs";

const REFRESH_MS = 250;

function create({ viewer, rings, read, gameData }) {
  const settings = sharedRangeSettings();
  const sources = gameData ? engineSources(gameData) : guessedSources(viewer, read);
  let made = [];
  const refresh = () => {
    const world = worldOf(viewer, sources);
    const on = settings.isOn;
    const where = (ring) => {
      if (ring.unit < 0) return ring;
      const [x, , z] = world.units.position(ring.unit);
      return { x, z };
    };
    const wanted = [
      ...selectedRings(world, on, settings.opacity),
      ...defenceRingsOf(world, on, settings.defenceKind),
    ];
    made = mergeRings(onMap(wanted, world.mapSpan), where);
    rings.set("ranges", made);
  };
  const toggleAttack = () => settings.set("attackrange", !settings.isOn("attackrange"));
  refresh();
  const timer = setInterval(refresh, REFRESH_MS);
  return {
    // BAR's alt+. and alt+, cycle a unit's weapons; here a unit has one ring, so both toggle it.
    actions: { attack_range_inc: toggleAttack, attack_range_dec: toggleAttack },
    report: () => ({ rings: made.map((r) => [r.unit, r.radius]) }),
    stop() {
      clearInterval(timer);
      rings.clear("ranges");
    },
  };
}

export const rangeRings = feature({
  id: "range-rings",
  modes: ["replay", "recorded", "skirmish", "scenario"],
  devices: ["desktop", "phone"], // phones too: the project owner's decision
  actions: ["attack_range_inc", "attack_range_dec"],
  parts: ["overlay", "settings"],
  create,
});
