// The skirmish's data check (datacheck=1): what the engine's data source gave the page, and what
// the features made of it, measured on the page:
//   load      the size and time of each answer (units, spots), and what a few units say
//   rings     units of the player's given with the engine's cheat (for the check only) are selected;
//             the range rings drawn are those the engine's definitions say (attack, anti-air,
//             sensors), for a Cortex and a Legion unit when the game has the latter
//   metal     the spots' values are drawn at the start (a project decision), and an
//             extractor given on a metal spot dims its spot
// The check ends with cheats off again.

import { defRanges, defSensors } from "../../../../pages/player/features/range-model.mjs";
import { PLAYER_TEAM } from "../../../../pages/player/skirmish/setup.mjs";

const WAIT_MS = 20000;
const SETTLE_FRAMES = 300;
const GIVE_FRAMES = 10;
// Units given to the player and looked at: a Cortex fighter and radar, a Legion commander. Units
// the game does not have are reported as missing.
const SAMPLES = ["corak", "corrad", "corllt", "legcom", "armcom", "armmex"];
const GIVEN = ["corak", "corrad", "legcom"];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return Math.round(performance.now() - started);
}

const framesPass = (viewer, frames) => {
  const from = viewer.units.frame;
  return until(() => viewer.units.frame >= from + frames);
};

async function engineDoes(channel, lines) {
  channel.action(lines);
  await until(() => channel.settled());
}

// The definition of each name, and what the data says of its weapons and sensors.
export function sampleUnits(units, names) {
  const byName = new Map([...units.values()].map((u) => [u.name, u]));
  const ranges = defRanges(units);
  return Object.fromEntries(
    names.map((name) => {
      const unit = byName.get(name);
      if (!unit) return [name, null];
      return [
        name,
        { id: unit.id, ranges: ranges.get(unit.id) ?? null, sensors: defSensors(unit) },
      ];
    }),
  );
}

// The radii of the rings the data says a unit has (attack, water, anti-air, then the sensors).
export function expectedRadii(sample, sensors = true) {
  const { ground = 0, water = 0, air = 0 } = sample.ranges ?? {};
  const own = sensors ? [sample.sensors.radar, sample.sensors.sonar, sample.sensors.jammer] : [];
  const los = sensors ? [sample.sensors.los] : [];
  return [ground, water, air, ...own, ...los].filter((radius) => radius > 0);
}

// The unit of `team` given at `at` once the page has one, by name (`defIds`: id of the name).
function newUnit(viewer, defId, known) {
  return viewer.units.ids().find((id) => !known.has(id) && viewer.units.def(id) === defId);
}

async function give(ctx, name, sample, at) {
  const { viewer, channel } = ctx;
  const known = new Set(viewer.units.ids());
  const [x, y, z] = at.map(Math.round);
  await engineDoes(channel, [`give 1 ${name} ${PLAYER_TEAM} @${x},${y},${z}`]);
  const found = await until(() => newUnit(viewer, sample.id, known) !== undefined);
  return found === null ? null : newUnit(viewer, sample.id, known);
}

// Selects `id` and reads the range rings drawn for it until they are as the data says.
async function ringsOf(ctx, id, sample) {
  const { hud, host } = ctx;
  hud.select([id]);
  const rings = () =>
    host
      .part("range-rings")
      .report()
      .rings.filter(([unit]) => unit === id);
  const wanted = expectedRadii(sample).sort((a, b) => a - b);
  const same = () =>
    JSON.stringify(
      rings()
        .map(([, r]) => r)
        .sort((a, b) => a - b),
    ) === JSON.stringify(wanted);
  const ms = await until(same);
  return { drawn: rings().map(([, r]) => r), wanted, ok: ms !== null };
}

async function checkRings(ctx, samples, around) {
  const result = {};
  let offset = 0;
  for (const name of GIVEN) {
    const sample = samples[name];
    if (!sample) {
      result[name] = { missing: true };
      continue;
    }
    offset += 60;
    const id = await give(ctx, name, sample, [around[0] + offset, around[1], around[2]]);
    result[name] =
      id === null ? { ok: false, error: "not given" } : { id, ...(await ringsOf(ctx, id, sample)) };
  }
  return result;
}

// The spot nearest `to` ({x, z}).
function nearestSpot(spots, to) {
  return [...spots].sort(
    (a, b) => Math.hypot(a.x - to[0], a.z - to[2]) - Math.hypot(b.x - to[0], b.z - to[2]),
  )[0];
}

async function checkMetal(ctx, samples, answer, commander) {
  const { viewer, host } = ctx;
  const spots = answer.spots;
  const spot = nearestSpot(spots, viewer.units.position(commander));
  const seen = () => host.part("metal-spots").report().spots;
  const taken = () => seen().filter((s) => s.occupied).length;
  const valuesAtStart = host.part("metal-spots").report().values;
  const before = taken();
  const extractor = samples.armmex;
  if (!spot || !extractor) return { ok: false, error: "no spot or no extractor definition" };
  const id = await give(ctx, "armmex", extractor, [
    spot.x,
    viewer.groundHeight(spot.x, spot.z),
    spot.z,
  ]);
  const ms = await until(() => taken() > before);
  return {
    spots: spots.length,
    spot: [spot.x, spot.z],
    extractor: id,
    valuesAtStart,
    occupiedBefore: before,
    occupiedAfter: taken(),
    ms,
    ok: ms !== null && valuesAtStart,
  };
}

export async function checkData({ viewer, hud, skirmish, channel, host }) {
  const data = skirmish.gameData;
  const [units, answer] = await Promise.all([data.units, data.spots]).catch(() => [null, null]);
  if (!units) return { ok: false, error: data.error?.message ?? "no data" };
  const own = () => viewer.units.ids().find((id) => viewer.units.team(id) === PLAYER_TEAM);
  await until(() => own() !== undefined);
  await framesPass(viewer, SETTLE_FRAMES);
  const commander = own();
  const samples = sampleUnits(units, SAMPLES);
  const ctx = { viewer, hud, channel, host };
  await engineDoes(channel, ["cheat 1"]);
  await framesPass(viewer, GIVE_FRAMES);
  const around = viewer.units.position(commander);
  const rings = await checkRings(ctx, samples, around);
  const metal = await checkMetal(ctx, samples, answer, commander);
  await engineDoes(channel, ["cheat 0"]);
  const load = { ...data.stats, unitCount: units.size, spotCount: answer.spots.length };
  const ok = Object.values(rings).every((r) => r.missing || r.ok) && metal.ok;
  return { load, samples, rings, metal, ok };
}
