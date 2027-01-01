// The events file (replay-events.mjs) from an answer of Gex's game-event API
// (github.com/Varunda/gex, GameOutput.cs; its JSON has the properties' names in camel case).
// Plain values in and out, no browser or Node interface, so that it runs anywhere. A list the
// answer lacks is taken as empty.
//
// What the answer's fields need:
// - unitsTaken repeats unitsGiven without the receiver, so only unitsGiven is read.
// - transportTeamID is not the transport's team; the carried unit's team stands for it.
// - unitsCreated.completed is 0 for a unit that was never finished, and for all units of a game
//   processed before the field was there.

import { fightsOf } from "./event-fights.mjs";
import { COMMANDER, EVENTS_FORMAT, EVENTS_VERSION, FACTORY } from "./replay-events.mjs";

// What is worth a row of its own, in metal.
const LOST_METAL = 500;
const BUILT_METAL = 1000;
const FLOWN_METAL = 100; // leaves out what some commanders wear
const FUSION_METAL = 3000;
const GIFT_FRAMES = 10 * 30; // gifts of one player to another within this are one
const LOAD_FRAMES = 10 * 30; // as are loads of one transport

// The engine's reasons for a unit's end that are no loss (SolidObject.h, as negative weapons):
// reclaimed, its factory gone, taken off a factory, decayed unfinished, turned into a wreck,
// removed by the game (all that is left of a team that is out).
const NO_LOSS = new Set([-12, -15, -16, -19, -20, -21]);

// A player's first of each is a row whatever it costs. The first that fits names the row.
const FIRSTS = [
  ["tier3-unit", (d) => d.tier === 3 && d.kind !== FACTORY],
  ["tier3-factory", (d) => d.tier === 3 && d.kind === FACTORY],
  ["tier2-factory", (d) => d.tier === 2 && d.kind === FACTORY],
  ["nuke", (d) => d.group === "nuke"],
  ["antinuke", (d) => d.group === "antinuke"],
  ["fusion", (d) => d.group === "energy" && d.metal >= FUSION_METAL],
  ["factory", (d) => d.kind === FACTORY],
];

const FACTORY_TIERS = { buildert2: 2, buildert3: 3 }; // by the game's unit group

const byFrame = (list) => [...(list ?? [])].sort((a, b) => a.frame - b.frame);
const whole = Math.round;
// -1 stands for a place the engine did not know.
const placeOf = (x, z) => (x === -1 || z === -1 ? [null, null] : [whole(x), whole(z)]);

function kindOf(def) {
  if (def.isCommander) return COMMANDER;
  return def.isFactory ? FACTORY : "";
}

function definitions(answer) {
  return new Map(
    (answer.unitDefinitions ?? []).map((def) => [
      def.definitionID,
      {
        name: def.definitionName,
        shown: def.name || def.definitionName,
        metal: whole(def.metalCost),
        kind: kindOf(def),
        group: def.unitGroup,
        tier: def.isFactory ? (FACTORY_TIERS[def.unitGroup] ?? 1) : 0,
      },
    ]),
  );
}

// A unit is of the lowest tier among the factories seen making it, 0 where none was.
function addTiers(defs, answer) {
  for (const made of answer.factoryUnitCreated ?? []) {
    const unit = defs.get(made.definitionID);
    const tier = defs.get(made.factoryDefinitionID)?.tier;
    if (unit && tier && unit.kind === "") unit.tier = unit.tier ? Math.min(unit.tier, tier) : tier;
  }
}

// The units that rows name, numbered as they come.
class UnitTable {
  constructor(defs) {
    this.defs = defs;
    this.numbers = new Map();
  }

  number(id) {
    if (!this.defs.has(id)) return null;
    if (!this.numbers.has(id)) this.numbers.set(id, this.numbers.size);
    return this.numbers.get(id);
  }

  rows() {
    return [...this.numbers.keys()].map((id) => {
      const { name, shown, metal, kind, tier } = this.defs.get(id);
      return [name, shown, metal, kind, tier];
    });
  }
}

// When a unit was finished; null for one that never was. What a game starts with is whole.
function finishedFrames(answer) {
  const created = answer.unitsCreated ?? [];
  const known = created.some((unit) => unit.completed > 0);
  return (unit) => (known && unit.frame > 0 ? unit.completed || null : unit.frame);
}

// A unit that was still being built is no loss.
function realLosses(answer, defs) {
  const finished = finishedFrames(answer);
  const unfinished = new Set(
    (answer.unitsCreated ?? []).filter((u) => finished(u) === null).map((u) => u.unitID),
  );
  return byFrame(answer.unitsKilled).filter(
    (k) =>
      defs.has(k.definitionID) && !NO_LOSS.has(k.weaponDefinitionID) && !unfinished.has(k.unitID),
  );
}

function lostRows(losses, defs, table) {
  const worth = ({ definitionID }) => {
    const { metal, kind } = defs.get(definitionID);
    return metal >= LOST_METAL || kind === COMMANDER;
  };
  return losses.filter(worth).map((k) => {
    const by = k.attackerTeam ?? null;
    const unit = table.number(k.definitionID);
    const place = placeOf(k.killedX, k.killedZ);
    return [k.frame, k.teamID, unit, ...place, by, table.number(k.attackerDefinitionID)];
  });
}

function fightRows(losses, defs) {
  const placed = losses
    .filter((k) => placeOf(k.killedX, k.killedZ)[0] !== null)
    .map((k) => ({
      frame: k.frame,
      team: k.teamID,
      metal: defs.get(k.definitionID).metal,
      x: k.killedX,
      z: k.killedZ,
    }));
  return fightsOf(placed).map(({ first, last, x, z, teams }) => [
    first,
    last,
    whole(x),
    whole(z),
    [...teams].map(([team, { units, metal }]) => [team, units, metal]),
  ]);
}

// Names a unit that is a player's first of a kind: (team, def) -> a word or undefined.
function firstsNamer() {
  const had = new Set();
  return (team, def) => {
    const fitting = FIRSTS.filter(([, fits]) => fits(def)).map(([word]) => word);
    const word = fitting.find((w) => !had.has(`${team}:${w}`));
    for (const w of fitting) had.add(`${team}:${w}`);
    return word;
  };
}

function builtRows(answer, defs, table) {
  const finished = finishedFrames(answer);
  const firstOf = firstsNamer();
  const units = (answer.unitsCreated ?? [])
    .filter((u) => defs.has(u.definitionID) && finished(u) !== null)
    .map((u) => ({ ...u, frame: finished(u) }));
  const rows = [];
  for (const u of byFrame(units)) {
    const def = defs.get(u.definitionID);
    const first = firstOf(u.teamID, def);
    if (def.kind === COMMANDER || (!first && def.metal < BUILT_METAL)) continue;
    const row = [u.frame, u.teamID, table.number(u.definitionID), ...placeOf(u.unitX, u.unitZ)];
    rows.push(first ? [...row, first] : row);
  }
  return rows;
}

// Puts each item in the latest group with its key that began at most `frames` before it.
function grouped(items, keyOf, frames) {
  const groups = [];
  const latest = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const group = latest.get(key);
    if (group && item.frame - group[0].frame <= frames) {
      group.push(item);
      continue;
    }
    const fresh = [item];
    latest.set(key, fresh);
    groups.push(fresh);
  }
  return groups;
}

// Shown by its dearest unit.
function givenRows(answer, defs, table) {
  const metalOf = (g) => defs.get(g.definitionID).metal;
  const given = byFrame(answer.unitsGiven).filter((g) => defs.has(g.definitionID));
  return grouped(given, (g) => `${g.teamID}>${g.newTeamID}`, GIFT_FRAMES).map((group) => {
    const best = group.reduce((a, b) => (metalOf(b) > metalOf(a) ? b : a));
    const metal = group.reduce((sum, g) => sum + metalOf(g), 0);
    const { frame, teamID, newTeamID } = group[0];
    const place = placeOf(best.unitX, best.unitZ);
    const unit = table.number(best.definitionID);
    return [frame, teamID, newTeamID, ...place, group.length, metal, unit];
  });
}

// Each load with the drop that ended it, if any: the unit's next one by the same transport.
function rides(answer) {
  const drops = byFrame(answer.transportUnloaded);
  const loads = byFrame(answer.transportLoaded);
  const sameRide = (a, b) => a.unitID === b.unitID && a.transportUnitID === b.transportUnitID;
  return loads.map((load) => {
    const after = (e) => sameRide(e, load) && e.frame > load.frame;
    const next = loads.find(after)?.frame ?? Number.POSITIVE_INFINITY;
    return { ...load, drop: drops.find((d) => after(d) && d.frame <= next) ?? null };
  });
}

// The definition of the unit with this id at a frame: ids are used again in a long game.
function unitLookup(answer) {
  const created = byFrame(answer.unitsCreated);
  return (id, frame) => created.findLast((u) => u.unitID === id && u.frame <= frame)?.definitionID;
}

function flownRows(answer, defs, table) {
  const definitionOf = unitLookup(answer);
  const worth = rides(answer).filter((r) => defs.get(r.definitionID)?.metal >= FLOWN_METAL);
  const keyOf = (r) => `${r.transportUnitID}:${r.teamID}:${r.definitionID}`;
  return grouped(worth, keyOf, LOAD_FRAMES).map((group) => {
    const [{ frame, teamID, definitionID, transportUnitID, unitX, unitZ }] = group;
    const drop = group.find((r) => r.drop)?.drop;
    const unit = table.number(definitionID);
    const by = table.number(definitionOf(transportUnitID, frame));
    const load = [frame, teamID, unit, group.length, by, ...placeOf(unitX, unitZ)];
    return drop ? [...load, drop.frame, ...placeOf(drop.unitX, drop.unitZ)] : load;
  });
}

const outRows = (answer) => byFrame(answer.teamDiedEvents).map((t) => [t.frame, t.teamID]);

// How many of `frames` (in order) are at or before each of `at` (in order).
function countsAt(frames, at) {
  let n = 0;
  return at.map((frame) => {
    while (n < frames.length && frames[n] <= frame) n++;
    return n;
  });
}

// A team that is out has no more samples: its last value stands.
function seriesAt(samples, at, value) {
  const counts = countsAt(
    samples.map((s) => s.frame),
    at,
  );
  return counts.map((n) => (n === 0 ? 0 : whole(value(samples[n - 1]))));
}

function statsOf(answer, losses) {
  const samples = byFrame(answer.teamStats);
  const frames = [...new Set(samples.map((s) => s.frame))];
  const teams = [...new Set(samples.map((s) => s.teamID))].sort((a, b) => a - b);
  return {
    frames,
    teams: teams.map((team) => {
      const own = samples.filter((s) => s.teamID === team);
      const lost = losses.filter((k) => k.teamID === team).map((k) => k.frame);
      return {
        team,
        metal: seriesAt(own, frames, (s) => s.metalProduced),
        damage: seriesAt(own, frames, (s) => s.damageDealt),
        killed: seriesAt(own, frames, (s) => s.unitsKilled),
        lost: countsAt(lost, frames),
      };
    }),
  };
}

/** The events file of `answer`; `credit` ({name, url}) is shown in the panel. */
export function eventsFromGex(answer, { credit = null } = {}) {
  const defs = definitions(answer);
  addTiers(defs, answer);
  const table = new UnitTable(defs);
  const losses = realLosses(answer, defs);
  const rows = {
    lost: lostRows(losses, defs, table),
    fights: fightRows(losses, defs),
    built: builtRows(answer, defs, table),
    given: givenRows(answer, defs, table),
    flown: flownRows(answer, defs, table),
    out: outRows(answer),
  };
  return {
    format: EVENTS_FORMAT,
    version: EVENTS_VERSION,
    ...(credit ? { credit } : {}),
    units: table.rows(),
    ...rows,
    stats: statsOf(answer, losses),
  };
}
