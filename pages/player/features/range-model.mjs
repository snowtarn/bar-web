// Range rings per unit: weapon and sensor ranges and their colours, from the data source's unit
// definitions, or in a replay guessed from weapon names (`<unit>_<weapon>`). Pure functions.
// (BAR gui_attackrange_gl4.lua, gui_defenserange_gl4.lua, gui_sensor_ranges_*.lua), one ring
// per kind and unit.

import { ShotKind } from "../../../renderer/ts/scene/dist/index.js";
import { antiNukeCover, defenceClasses } from "./defence-classes.mjs";

// The widgets' colours, alpha raised for thin lines; sensor rings wider, being mostly off screen.
// `fade`: camera distances where a ring starts to fade and is gone (BAR fadeparams).
// `outlineFadeOffset`: BAR attack widget outer_fade_height_difference.
const OUTLINE_FADE_OFFSET = 2500;
export const LOOK = Object.freeze({
  attack: {
    colour: [1.0, 0.25, 0.1, 0.85],
    width: 2,
    fade: [4000, 6000],
    outlineFadeOffset: OUTLINE_FADE_OFFSET,
  }, // attackrange ground
  water: { colour: [0.48, 0.67, 1.0, 0.85], width: 2, fade: [4000, 6000] }, // defenserange ground_water
  defence: { colour: [1.0, 0.2, 0.08, 0.9], width: 2.5, fade: [2200, 5500] }, // defenserange ground
  air: {
    colour: [0.8, 0.44, 1.0, 0.8],
    width: 2,
    fade: [2000, 5000],
    outlineFadeOffset: OUTLINE_FADE_OFFSET,
  }, // attackrange AA
  defenceAir: { colour: [0.8, 0.44, 1.0, 0.8], width: 2.5, fade: [3200, 8000] }, // defenserange air
  cannon: { colour: [1.0, 0.2, 0.08, 0.9], width: 2.5, fade: [2000, 8000] }, // defenserange cannon
  nuke: { colour: [1.0, 0.95, 0.2, 0.85], width: 2.5 }, // defenserange nuke (an anti-nuke's cover)
  radar: { colour: [0.0, 1.0, 0.0, 0.85], width: 3 }, // sensor_ranges_radar
  sonar: { colour: [0.5, 0.7, 0.9, 0.85], width: 3 }, // sensor_ranges_sonar
  los: { colour: [0.9, 0.9, 0.9, 0.7], width: 2 }, // sensor_ranges_los
  jammer: { colour: [0.9, 0.22, 0.2, 0.85], width: 3 }, // sensor_ranges_jammer_preview
});

// The widgets' lower limits: a sensor with less range is not drawn.
const MIN_SENSOR = { radar: 500, sonar: 150, los: 100, jammer: 1 };

// Bombs have no range ring: the widget sets their range to 0.
const NO_RANGE_KINDS = new Set([ShotKind.None, ShotKind.Bomb, ShotKind.Debris]);

// A weapon's unit: its name up to an underscore, the longest first.
function ownerOf(weaponName, defIdByName) {
  for (let cut = weaponName.lastIndexOf("_"); cut > 0; cut = weaponName.lastIndexOf("_", cut - 1)) {
    const id = defIdByName.get(weaponName.slice(0, cut));
    if (id !== undefined) return id;
  }
  return undefined;
}

// Map(def id -> {ground, water}): longest weapon range on land and under water.
export function weaponRanges(unitDefs, weaponDefs) {
  const defIdByName = new Map(unitDefs.filter((d) => d.present).map((d) => [d.name, d.id]));
  const ranges = new Map();
  for (const weapon of weaponDefs) {
    if (!weapon.present || weapon.harmless || weapon.range <= 0) continue;
    if (NO_RANGE_KINDS.has(weapon.kind)) continue;
    const id = ownerOf(weapon.name, defIdByName);
    if (id === undefined) continue;
    const entry = ranges.get(id) ?? { ground: 0, water: 0 };
    const field = weapon.kind === ShotKind.Torpedo ? "water" : "ground";
    entry[field] = Math.max(entry[field], weapon.range);
    ranges.set(id, entry);
  }
  return ranges;
}

const NO_RANGE_TYPES = new Set(["AircraftBomb", "Shield"]);

export function targetClassOf(weapon) {
  if (weapon.water || weapon.type === "TorpedoLauncher") return "water";
  if (weapon.air || !weapon.ground) return "air";
  return "ground";
}

// Map(def id -> {ground, water, air, nuke}): longest range per class.
// An interceptor's ring is what it covers (`nuke`), not how far its rockets fly.
export function defRanges(units) {
  const ranges = new Map();
  for (const unit of units.values()) {
    const entry = { ground: 0, water: 0, air: 0, nuke: 0 };
    for (const weapon of unit.weapons ?? []) {
      if (weapon.range <= 0 || NO_RANGE_TYPES.has(weapon.type)) continue;
      const kind = weapon.coverage ? "nuke" : targetClassOf(weapon);
      entry[kind] = Math.max(entry[kind], weapon.coverage ?? weapon.range);
    }
    if (entry.ground + entry.water + entry.air + entry.nuke > 0) ranges.set(unit.id, entry);
  }
  return ranges;
}

// Elmos.
export function defSensors(unit) {
  return {
    radar: unit.radar ?? 0,
    sonar: unit.sonar ?? 0,
    jammer: unit.jammer ?? 0,
    los: unit.los ?? 0,
  };
}

function ring(unit, radius, look, extra = {}) {
  return {
    ...extra,
    unit,
    x: 0,
    z: 0,
    radius,
    width: look.width,
    colour: look.colour,
    fade: look.fade,
    look,
  };
}

function rangeRings(unit, range, ground, air) {
  const rings = [];
  // Water first: a commander reaches as far on land, and its attack ring goes on top.
  if (range.water > 0) rings.push(ring(unit, range.water, LOOK.water, { against: "ground" }));
  if (range.ground > 0) rings.push(ring(unit, range.ground, ground, { against: "ground" }));
  if (range.air > 0) rings.push(ring(unit, range.air, air, { against: "air" }));
  if (range.nuke > 0) rings.push(ring(unit, range.nuke, LOOK.nuke, { against: "nuke" }));
  return rings;
}

export function attackRings(unit, range) {
  return rangeRings(unit, range, LOOK.attack, LOOK.air);
}

export function defenceRings(unit, range) {
  return rangeRings(unit, range, LOOK.defence, LOOK.defenceAir);
}

// A guess knows no anti-air range (`air` missing): an anti-air defence's longest range is it.
const CLASS_RINGS = {
  ground: (unit, range) =>
    rangeRings(unit, { ground: range.ground, water: range.water }, LOOK.defence),
  cannon: (unit, range) =>
    rangeRings(unit, { ground: range.ground, water: range.water }, LOOK.cannon),
  air: (unit, range) => rangeRings(unit, { air: range.air ?? range.ground }, null, LOOK.defenceAir),
  nuke: (unit, range) => rangeRings(unit, { nuke: range.nuke }),
  lrpc: () => [], // off in BAR's defaults and not in its settings window
};

export function classRings(unit, range, classes) {
  return [...new Set(classes)].flatMap((c) => CLASS_RINGS[c](unit, range));
}

// `opacity(kind)`: the player's factor on the colour's alpha.
export function sensorRings(unit, sensors, opacity = () => 1) {
  return Object.keys(MIN_SENSOR)
    .filter((kind) => (sensors[kind] ?? 0) >= MIN_SENSOR[kind])
    .map((kind) => dimmed(ring(unit, sensors[kind], LOOK[kind]), opacity(kind)));
}

// The look stays the same: rings of one look are merged.
function dimmed(ring, factor) {
  if (factor === 1) return ring;
  const [r, g, b, a] = ring.colour;
  return { ...ring, colour: [r, g, b, Math.min(1, a * factor)] };
}

// In a view of everything all are "enemy".
export function sideOf(allyTeamOfUnit, shownAllyTeam) {
  return shownAllyTeam >= 0 && allyTeamOfUnit === shownAllyTeam ? "ally" : "enemy";
}

// BAR's selectionDisableThreshold 512 times selectionDisableThresholdMult 0.7.
export const MAX_SELECTED_RINGS = 358;

export function selectedRings(world, on, opacity) {
  const rings = [];
  for (const id of [...world.selection].filter(world.sees).slice(0, MAX_SELECTED_RINGS)) {
    const def = world.units.def(id);
    const range = world.ranges.get(def);
    if (on("attackrange") && range) rings.push(...attackRings(id, range));
    const sensors = on("sensorrange") ? world.sensorsOf(def) : null;
    if (sensors) rings.push(...sensorRings(id, sensors, opacity));
  }
  return rings;
}

// Anti-nuke cover: the engine's (`nuke`), else BAR's files' value.
function withCover(range, name) {
  return range.nuke === undefined ? { ...range, nuke: antiNukeCover(name) } : range;
}

// Of the defences the shown team sees: merged, a hidden one would cut its arc out of the others' outline.
// `kindOn(side, against)`: whether a side's rings against "ground", "air" or "nuke" show.
export function defenceRingsOf(world, on, kindOn = () => true) {
  const rings = [];
  const { units } = world;
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const def = units.def(id);
    const range = world.ranges.get(def);
    const name = world.unitDefs[def]?.name ?? "";
    const classes = defenceClasses(name);
    if (!range || classes.length === 0 || units.built(id) < 1 || !world.sees(id)) continue;
    const side = sideOf(world.allyOf(units.team(id)), world.shownAlly);
    if (!on(side === "ally" ? "allydefence" : "defencerange")) continue;
    const made = classRings(id, withCover(range, name), classes);
    rings.push(...made.filter((r) => kindOn(side, r.against)));
  }
  return rings;
}

// `span`: the map's diagonal, elmos. A wider ring (a Juno's 32,000) has no edge on the map, and
// merged it would hide every ring inside it.
export function onMap(rings, span) {
  return rings.filter((r) => r.radius <= span);
}
