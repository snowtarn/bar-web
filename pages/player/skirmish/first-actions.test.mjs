import assert from "node:assert/strict";
import { test } from "node:test";
import { Seen } from "../../../renderer/ts/scene/dist/index.js";
import { checkedEvent } from "../../usage/catalogue.mjs";
import {
  cameraMoved,
  countsOf,
  createFirsts,
  enemySeen,
  finishedUnit,
  lostUnit,
  teller,
} from "./first-actions.mjs";

// The units as the viewer shows them: {id: {team, built, seen}}.
function unitsOf(byId) {
  const ids = () => Object.keys(byId).map(Number);
  return {
    get count() {
      return ids().length;
    },
    id: (index) => ids()[index],
    team: (id) => byId[id].team,
    alive: (id) => id in byId,
    built: (id) => byId[id].built ?? 1,
  };
}

const hostOf = (reports) => ({ part: (id) => reports[id] && { report: () => reports[id] } });

test("each kind keeps the time of its first look", () => {
  let now = 3;
  let selected = false;
  const { look } = createFirsts({ select_s: () => selected, loss_s: () => false }, () => now);
  assert.deepEqual(look(), {});
  selected = true;
  assert.deepEqual(look(), { select_s: 3 });
  now = 9;
  assert.deepEqual(look(), { select_s: 3 });
});

test("told once with nothing, then only when there is something new", () => {
  const firsts = {};
  const told = [];
  const tell = teller(
    () => firsts,
    (fields) => told.push(fields),
  );
  tell();
  tell();
  firsts.camera_s = 4;
  tell();
  tell();
  assert.deepEqual(told, [{}, { camera_s: 4 }]);
  for (const fields of told) assert.ok(checkedEvent("skirmish_first", fields));
});

test("a click that places a building counts as placing, not as an order", () => {
  const host = hostOf({
    orders: { orders: 5, builds: 2, buildings: 3 },
    "area-orders": { given: 1 },
    formation: { lines: 1 },
    "build-preview": { lines: { given: 1 }, extractors: { given: 1 } },
    selection: { selections: 3, kept: 1 },
  });
  assert.deepEqual(countsOf(host), { selections: 4, orders: 5, buildings: 3, places: 4 });
});

test("features that are not there count nothing", () => {
  assert.deepEqual(countsOf(hostOf({})), { selections: 0, orders: 0, buildings: 0, places: 0 });
});

test("the camera moved: by a tenth of its distance, or turned", () => {
  const from = { x: 100, z: 100, distance: 1000, yaw: 0, pitch: 1 };
  const camera = { target: [100, 0, 100], distance: 1000, yaw: 0, pitch: 1 };
  assert.equal(cameraMoved(from, { ...camera, target: [150, 80, 100] }), false);
  assert.equal(cameraMoved(from, { ...camera, target: [250, 0, 100] }), true);
  assert.equal(cameraMoved(from, { ...camera, distance: 800 }), true);
  assert.equal(cameraMoved(from, { ...camera, yaw: 0.2 }), true);
});

test("a unit is finished when one of ours seen in construction is complete", () => {
  const byId = { 1: { team: 0 }, 2: { team: 0, built: 0.4 }, 3: { team: 1, built: 0.4 } };
  const finished = finishedUnit(unitsOf(byId), 0);
  assert.equal(finished(), false);
  byId[3].built = 1;
  assert.equal(finished(), false);
  byId[2].built = 1;
  assert.equal(finished(), true);
});

test("a unit is lost when one of ours is gone or taken, not when the enemy's is", () => {
  for (const lose of [(byId) => delete byId[1], (byId) => (byId[1].team = 1)]) {
    const byId = { 1: { team: 0 }, 2: { team: 1 } };
    const lost = lostUnit(unitsOf(byId), 0);
    assert.equal(lost(), false);
    delete byId[2];
    assert.equal(lost(), false);
    lose(byId);
    assert.equal(lost(), true);
  }
});

test("an enemy is seen in sight, not on the radar, and never an ally or Gaia", () => {
  const byId = { 1: { team: 0 }, 2: { team: 1 }, 3: { team: 2 }, 4: { team: 3 } };
  const sight = { 1: Seen.Visible, 2: Seen.Visible, 3: Seen.Radar, 4: Seen.Visible };
  const viewer = {
    teams: [{ allyTeam: 0 }, { allyTeam: 0 }, { allyTeam: 1 }, { allyTeam: 2, gaia: true }],
    units: unitsOf(byId),
    sight: { seen: (id) => sight[id] },
    viewAllyTeam: 0,
  };
  const seen = enemySeen(viewer, 0);
  assert.equal(seen(), false);
  sight[3] = Seen.Visible;
  assert.equal(seen(), true);
  viewer.viewAllyTeam = -1; // the view of our side is not there yet
  assert.equal(seen(), false);
});
