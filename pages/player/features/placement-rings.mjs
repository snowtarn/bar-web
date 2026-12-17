// Range rings of a building being placed: weapon rings as BAR's defence range widget draws them
// (BAR gui_defenserange_gl4.lua), other ranges as the engine's GUI does (engine CGuiHandler
// DrawUnitDefRanges). The extraction range is left out: BAR hides it on maps with metal spots.

import { defenceRings, LOOK } from "./range-model.mjs";

// Engine cmdcolors, alpha raised as the range rings' are.
const PLACEMENT_LOOK = Object.freeze({
  build: { colour: [0.3, 1.0, 0.3, 0.7], width: 1.5 }, // rangeBuild
  shield: { colour: [0.8, 0.8, 0.3, 0.7], width: 1.5 }, // rangeShield
  seismic: { colour: [0.8, 0.1, 0.8, 0.7], width: 1.5 }, // rangeSeismic
  kamikaze: { colour: [0.8, 0.8, 0.1, 0.7], width: 1.5 }, // rangeKamikaze
});

const at = (rings, [x, z]) => rings.map((ring) => ({ ...ring, unit: -1, x, z }));

function ring(radius, look) {
  return { unit: -1, x: 0, z: 0, radius, width: look.width, colour: look.colour };
}

function engineRanges(unit) {
  const shield = Math.max(0, ...(unit.weapons ?? []).map((w) => w.shieldRadius ?? 0));
  const sensors = unit.sensorsSwitch
    ? [
        [unit.radar, LOOK.radar],
        [unit.sonar, LOOK.sonar],
        [unit.seismic, PLACEMENT_LOOK.seismic],
        [unit.jammer, LOOK.jammer],
        [unit.sonarJammer, LOOK.jammer],
      ]
    : [];
  return [
    [unit.canMove ? 0 : unit.buildDistance, PLACEMENT_LOOK.build],
    [shield, PLACEMENT_LOOK.shield],
    ...sensors,
    [unit.kamikaze, PLACEMENT_LOOK.kamikaze],
  ];
}

export function placementRings(unit, range, place) {
  if (!unit || !place) return [];
  const weapons = range ? defenceRings(-1, range) : [];
  const others = engineRanges(unit)
    .filter(([radius]) => (radius ?? 0) > 0)
    .map(([radius, look]) => ring(radius, look));
  return at([...weapons, ...others], place);
}

export function pointerPlace(builds, ground) {
  let best = null;
  let bestDistance = Infinity;
  for (const build of builds) {
    const distance = Math.hypot(build.x - ground[0], build.z - ground[2]);
    if (distance < bestDistance) [best, bestDistance] = [[build.x, build.z], distance];
  }
  return best;
}
