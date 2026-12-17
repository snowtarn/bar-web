// The skirmish's coverage check (coveragecheck=1): the minimap's features on a live game,
// measured on the page. Units given to the player with the engine's cheat (for the check only):
//   cover     a radar tower and a jammer: selecting the radar shows the radar's disc and the
//             jammer's (radii as the engine's definitions say); choosing the radar to build shows
//             a disc at the pointer
//   starts    the start boxes and start positions the engine knows (pass startboxes=always to see
//             them after the game's first frame)
//   marks     a ping drawn through the data source comes back as a mark
//   view      the keymap's togglelos action turns the coverage view on, and off again
// The check ends with cheats off again.

import { PLAYER_TEAM } from "../../../../pages/player/skirmish/setup.mjs";

const WAIT_MS = 20000;
const SETTLE_FRAMES = 150;
const GIVE_FRAMES = 10;
const RADAR = "armrad";
const JAMMER = "armjamt";
const PING = [3000, 3000];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(condition, timeoutMs = WAIT_MS) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await nextFrame();
  }
  return Math.round(performance.now() - started);
}

async function engineDoes(channel, lines) {
  channel.action(lines);
  await until(() => channel.settled());
}

const framesPass = (viewer, frames) => {
  const from = viewer.units.frame;
  return until(() => viewer.units.frame >= from + frames);
};

const newUnit = (viewer, def, known) =>
  viewer.units.ids().find((id) => !known.has(id) && viewer.units.def(id) === def);

async function give(ctx, def, name, at) {
  const { viewer, channel } = ctx;
  const known = new Set(viewer.units.ids());
  const [x, y, z] = at.map(Math.round);
  await engineDoes(channel, [`give 1 ${name} ${PLAYER_TEAM} @${x},${y},${z}`]);
  return (await until(() => newUnit(viewer, def, known) !== undefined)) === null
    ? null
    : newUnit(viewer, def, known);
}

const discsOf = (host) => host.part("sensor-coverage").report().discs;
const hasDisc = (host, unit, radius) => discsOf(host).some(([u, r]) => u === unit && r === radius);

// Select the radar: its disc and the jammer's are drawn.
async function checkCover(ctx, radar, jammer) {
  const { hud, host } = ctx;
  hud.select([radar.id]);
  const ms = await until(
    () => hasDisc(host, radar.id, radar.range) && hasDisc(host, jammer.id, jammer.range),
  );
  return { discs: discsOf(host), ok: ms !== null, ms };
}

// Choose the radar to build and put the pointer over the map: a disc at the pointer.
async function checkPlacing(ctx, radar) {
  const { skirmish, canvas, host } = ctx;
  skirmish.mode.send({ type: "choose-build", def: radar.def });
  const box = canvas.getBoundingClientRect();
  const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
  canvas.dispatchEvent(new PointerEvent("pointermove", { ...at, bubbles: true }));
  const ms = await until(() => hasDisc(host, -1, radar.range));
  skirmish.mode.send({ type: "cancel" });
  return { ok: ms !== null, ms };
}

async function checkPing(ctx) {
  const { skirmish, host } = ctx;
  await skirmish.gameData.query(`ping ${PING.join(" ")}`);
  const marks = () => host.part("map-marks").report().marks;
  const ms = await until(() => marks().length > 0);
  return { marks: marks(), ok: ms !== null, ms };
}

// Two presses of togglelos flip the view and flip it back (it may start on: coverageview=1).
function checkView({ host }) {
  const on = () => host.part("coverage-view").report().on;
  const start = on();
  const states = [];
  for (let press = 0; press < 2; press++) {
    host.run("togglelos");
    states.push(on());
  }
  return { states, ok: states[0] === !start && states[1] === start };
}

function checkStarts({ host }) {
  const seen = host.part("start-boxes").report();
  // The enemy's start is not told (the engine hides it), so the player's is the one to see.
  return { boxes: seen.boxes.length, starts: seen.starts.length, ok: seen.starts.length >= 1 };
}

// The definition and range of a unit the game's definitions have by name, or null.
function sampleOf(units, name, field) {
  const unit = [...units.values()].find((u) => u.name === name);
  return unit ? { def: unit.id, range: unit[field] } : null;
}

export async function checkCoverage({ viewer, hud, skirmish, channel, host, canvas }) {
  const units = await skirmish.gameData.units.catch(() => null);
  if (!units) return { ok: false, error: "no unit definitions" };
  const radar = sampleOf(units, RADAR, "radar");
  const jammer = sampleOf(units, JAMMER, "jammer");
  if (!radar || !jammer) return { ok: false, error: `${RADAR} or ${JAMMER} missing` };
  const own = () => viewer.units.ids().find((id) => viewer.units.team(id) === PLAYER_TEAM);
  await until(() => own() !== undefined);
  await framesPass(viewer, SETTLE_FRAMES);
  const around = viewer.units.position(own());
  const ctx = { viewer, hud, skirmish, channel, host, canvas };
  await engineDoes(channel, ["cheat 1"]);
  await framesPass(viewer, GIVE_FRAMES);
  radar.id = await give(ctx, radar.def, RADAR, [around[0] + 80, around[1], around[2]]);
  jammer.id = await give(ctx, jammer.def, JAMMER, [around[0] + 160, around[1], around[2]]);
  if (radar.id === null || jammer.id === null) return { ok: false, error: "units not given" };
  const result = {
    cover: await checkCover(ctx, radar, jammer),
    placing: await checkPlacing(ctx, radar),
    starts: checkStarts(ctx),
    marks: await checkPing(ctx),
    view: checkView(ctx),
  };
  await engineDoes(channel, ["cheat 0"]);
  return { ...result, ok: Object.values(result).every((r) => r.ok) };
}
