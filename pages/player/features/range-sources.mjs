// Where the range rings get the unit ranges from: the engine's unit definitions, or without them a
// guess from what the renderer reads (weapons matched by name, sensors from the game's files).

import { seesUnit } from "../viewer/seen.mjs";
import { defRanges, defSensors, weaponRanges } from "./range-model.mjs";
import { createSensorLookup } from "./sensor-defs.mjs";

// Made again when the definitions change, as they arrive after the first frames.
function guessedRanges(viewer) {
  let made = { unitDefs: null, weaponDefs: null, ranges: new Map() };
  return () => {
    const { unitDefs, weaponDefs } = viewer;
    if (unitDefs !== made.unitDefs || weaponDefs !== made.weaponDefs)
      made = { unitDefs, weaponDefs, ranges: weaponRanges(unitDefs, weaponDefs) };
    return made.ranges;
  };
}

export function guessedSources(viewer, read) {
  const sensors = createSensorLookup(read, () => viewer.unitDefs);
  return { ranges: guessedRanges(viewer), sensorsOf: (def) => sensors.sensors(def) };
}

const NOTHING = { ranges: () => new Map(), sensorsOf: () => null };

// `meanwhile`: the sources until the engine has answered; a failed answer leaves it so.
export function engineSources(gameData, meanwhile = NOTHING) {
  let units = null;
  let ranges = null;
  gameData.units
    .then((found) => {
      units = found;
      ranges = defRanges(found);
    })
    .catch(() => {}); // game-data.mjs has kept and logged why
  return {
    ranges: () => ranges ?? meanwhile.ranges(),
    sensorsOf(def) {
      if (!units) return meanwhile.sensorsOf(def);
      return units.has(def) ? defSensors(units.get(def)) : null;
    },
  };
}

export function rangeSources({ viewer, read, gameData }) {
  const guess = guessedSources(viewer, read);
  return gameData ? engineSources(gameData, guess) : guess;
}

// No bound while the viewer does not know the map's size.
function mapSpanOf(viewer) {
  const size = viewer.mapSize?.();
  return size ? Math.hypot(size.width, size.height) : Number.POSITIVE_INFINITY;
}

export function worldOf(viewer, sources) {
  const allyOf = (team) => viewer.teams[team]?.allyTeam ?? -1;
  return {
    mapSpan: mapSpanOf(viewer),
    units: viewer.units,
    unitDefs: viewer.unitDefs,
    ranges: sources.ranges(),
    sees: (id) => seesUnit(viewer, id),
    selection: viewer.selection,
    sensorsOf: sources.sensorsOf,
    allyOf,
    shownAlly: viewer.sight.allyTeam,
  };
}
