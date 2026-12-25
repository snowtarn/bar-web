// What a player has done or met in a game, each at its first time: the event skirmish_first. A look
// a second reads what the page counts and draws anyway. The event goes with the statistics'
// batches (each minute and as the page is left) and holds all first times so far, so the last one
// of a game is complete and a killed tab loses at most a minute.

import { sampling, track } from "../../usage/track.mjs";
import { seesUnit } from "../viewer/seen.mjs";

const LOOK_MS = 1000;
const CAMERA_CHANGE = 0.1; // of the camera's distance, or radians

function someUnit(units, test) {
  for (let i = 0; i < units.count; i++) if (test(units.id(i))) return true;
  return false;
}

// Orders and places given with the pointer, from the features' own counts.
export function countsOf(host) {
  const report = (id) => host.part(id)?.report?.() ?? {};
  const { orders = 0, builds = 0, buildings = 0 } = report("orders");
  const { selections = 0, kept = 0 } = report("selection");
  const { lines, extractors } = report("build-preview");
  return {
    selections: selections + kept,
    orders: orders - builds + (report("area-orders").given ?? 0) + (report("formation").lines ?? 0),
    buildings,
    places: builds + (lines?.given ?? 0) + (extractors?.given ?? 0),
  };
}

const poseOf = ({ target, distance, yaw, pitch }) => ({
  x: target[0],
  z: target[2],
  distance,
  yaw,
  pitch,
});

export function cameraMoved(from, camera) {
  const to = poseOf(camera);
  const reach = from.distance * CAMERA_CHANGE;
  return (
    Math.hypot(to.x - from.x, to.z - from.z) > reach ||
    Math.abs(to.distance - from.distance) > reach ||
    Math.abs(to.yaw - from.yaw) > CAMERA_CHANGE ||
    Math.abs(to.pitch - from.pitch) > CAMERA_CHANGE
  );
}

// True once a unit of `team` that was seen under construction is finished.
export function finishedUnit(units, team) {
  const building = new Set();
  const finished = (id) => {
    if (units.team(id) !== team) return false;
    if (units.built(id) >= 1) return building.has(id);
    building.add(id);
    return false;
  };
  return () => someUnit(units, finished);
}

// True once a unit of `team` seen before is gone or another's.
export function lostUnit(units, team) {
  const known = new Set();
  const isGone = (id) => !units.alive(id) || units.team(id) !== team;
  const keep = (id) => {
    if (units.team(id) === team) known.add(id);
    return false;
  };
  return () => {
    for (const id of known) if (isGone(id)) return true;
    return someUnit(units, keep);
  };
}

// In sight, not only on the radar.
export function enemySeen(viewer, team) {
  const own = viewer.teams[team]?.allyTeam;
  const isEnemy = ({ gaia, allyTeam } = { gaia: true }) => !gaia && allyTeam !== own;
  const enemy = (id) => isEnemy(viewer.teams[viewer.units.team(id)]) && seesUnit(viewer, id);
  return () => viewer.viewAllyTeam >= 0 && someUnit(viewer.units, enemy);
}

// {field: whether it has happened since now}
function signsOf({ viewer, host, team }) {
  const start = countsOf(host);
  const more = (name) => () => countsOf(host)[name] > start[name];
  const camera = poseOf(viewer.camera);
  const selected = more("selections");
  return {
    select_s: () => selected() && viewer.selection.length > 0, // a click on the ground clears it
    order_s: more("orders"),
    choose_s: more("buildings"),
    place_s: more("places"),
    built_s: finishedUnit(viewer.units, team),
    camera_s: () => cameraMoved(camera, viewer.camera),
    loss_s: lostUnit(viewer.units, team),
    enemy_s: enemySeen(viewer, team),
  };
}

// `seconds()`: the game's time. look() returns the first times so far.
export function createFirsts(signs, seconds) {
  const waiting = new Map(Object.entries(signs));
  const firsts = {};
  return {
    look() {
      for (const [field, happened] of waiting) {
        if (!happened()) continue;
        firsts[field] = seconds();
        waiting.delete(field);
      }
      return firsts;
    },
  };
}

// Tells the first times when there are new ones, and once with none.
export function teller(look, tell = (firsts) => track("skirmish_first", firsts)) {
  let told = -1;
  return () => {
    const firsts = look();
    const count = Object.keys(firsts).length;
    if (count === told) return;
    told = count;
    tell({ ...firsts });
  };
}

// From the game's start. Returns the function that ends it, telling the last.
export function watchFirsts({ viewer, host, team, seconds }) {
  const { look } = createFirsts(signsOf({ viewer, host, team }), seconds);
  const tell = teller(look);
  const timer = setInterval(look, LOOK_MS);
  const stopSampling = sampling(tell);
  return () => {
    clearInterval(timer);
    stopSampling();
    tell();
  };
}
