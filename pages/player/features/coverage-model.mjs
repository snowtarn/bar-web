// Radar and jammer cover on the minimap: a disc per sensor, as BAR's sensor range preview widgets
// draw it in circle mode (BAR gui_sensor_ranges_radar_preview.lua). Radar shows while one radar
// building is selected or placed, jammers always. Terrain blocking and the sweep are left out.

import { ShapeKind } from "../../../renderer/ts/scene/dist/index.js";
import { sideOf } from "./range-model.mjs";

// Elmos: 0.9 of the long radar tower's 2100, as the widget picks radars.
export const LONG_RADAR = 1890;

export const LOOK = Object.freeze({
  radar: { fill: [0.22, 0.85, 0.5, 0.33], outline: [0.45, 1.0, 0.57, 0.5] },
  alliedRadar: { fill: [0.35, 0.62, 0.5, 0.2], outline: [0.45, 1.0, 0.57, 0.3] },
  jammer: { fill: [0.9, 0.22, 0.2, 0.28], outline: [1.0, 0.45, 0.4, 0.55] },
  enemyJammer: { fill: [1.0, 0.55, 0.15, 0.2], outline: [1.0, 0.65, 0.3, 0.4] },
});

const OUTLINE_WIDTH = 1.5; // CSS pixels

function disc(unit, x, z, radius, look) {
  const { fill, outline } = look;
  return {
    unit,
    kind: ShapeKind.Disc,
    x,
    z,
    rx: radius,
    rz: radius,
    fill,
    outline,
    width: OUTLINE_WIDTH,
  };
}

export const isLongRadar = (sensors) => (sensors?.radar ?? 0) >= LONG_RADAR;
const hasJammer = (sensors) => (sensors?.jammer ?? 0) > 0;

function previewedRadar(world) {
  const [only, ...rest] = world.selection;
  if (only === undefined || rest.length > 0) return -1;
  const def = world.units.def(only);
  return world.unitDefs[def]?.building && isLongRadar(world.sensorsOf(def)) ? only : -1;
}

function radarShapes(world, previewed) {
  const shapes = [];
  const { units } = world;
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const def = units.def(id);
    const sensors = world.sensorsOf(def);
    if (!isLongRadar(sensors) || !world.unitDefs[def]?.building || units.built(id) < 1) continue;
    if (sideOf(world.allyOf(units.team(id)), world.shownAlly) !== "ally") continue;
    shapes.push(disc(id, 0, 0, sensors.radar, id === previewed ? LOOK.radar : LOOK.alliedRadar));
  }
  return shapes;
}

function jammerShapes(world) {
  const shapes = [];
  const { units } = world;
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const sensors = world.sensorsOf(units.def(id));
    if (!hasJammer(sensors) || units.built(id) < 1) continue;
    const ally = sideOf(world.allyOf(units.team(id)), world.shownAlly) === "ally";
    shapes.push(disc(id, 0, 0, sensors.jammer, ally ? LOOK.jammer : LOOK.enemyJammer));
  }
  return shapes;
}

function placingShapes(sensors, placing) {
  if (!sensors) return [];
  const shapes = [];
  if (isLongRadar(sensors)) shapes.push(disc(-1, placing.x, placing.z, sensors.radar, LOOK.radar));
  if (hasJammer(sensors)) shapes.push(disc(-1, placing.x, placing.z, sensors.jammer, LOOK.jammer));
  return shapes;
}

// `world` is range-sources.mjs's worldOf.
export function coverageShapes(world, placing = null) {
  const previewed = previewedRadar(world);
  const placed = placing ? world.sensorsOf(placing.def) : null;
  const radars = previewed >= 0 || isLongRadar(placed) ? radarShapes(world, previewed) : [];
  return [...radars, ...jammerShapes(world), ...placingShapes(placed, placing)];
}
