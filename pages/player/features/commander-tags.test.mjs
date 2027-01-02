import assert from "node:assert/strict";
import { test } from "node:test";
import { Seen } from "../../../renderer/ts/scene/dist/index.js";
import { behindHill, commanders, inSight, ownerOf, placeOf } from "./commander-tags.mjs";
import { rangeSettings } from "./range-settings.mjs";

const COM = 0;
const TANK = 1;

// Unit 2 is a tank and unit 3 a commander, both of `team`.
function game({ team = 0, dead = [] } = {}) {
  const defs = { 2: TANK, 3: COM };
  return {
    units: {
      count: 2,
      id: (i) => i + 2,
      def: (id) => defs[id],
      alive: (id) => !dead.includes(id),
      team: () => team,
    },
    unitDefs: [{ commander: true, height: 40 }, { commander: false }],
    teams: [
      { id: 0, colour: [1, 1, 0] },
      { id: 1, name: "Bot", colour: [0, 1, 0] },
      { id: 2, gaia: true, colour: [1, 1, 1] },
    ],
  };
}

const PLAYERS = [
  { team: 0, spectator: true, name: "Observer" },
  { team: 0, name: "Ada" },
];

test("only living commanders have a name", () => {
  assert.deepEqual([...commanders(game(), PLAYERS).keys()], [3]);
  assert.equal(commanders(game({ dead: [3] }), PLAYERS).size, 0);
});

test("radar contacts, ghosts and what the fog hides have no name", () => {
  const seenAs = (seen) => inSight({ ...game(), sight: { seen: () => seen } }, 3);
  assert.ok(seenAs(Seen.Visible));
  for (const seen of [Seen.Hidden, Seen.Radar, Seen.Ghost]) assert.ok(!seenAs(seen));
});

test("a commander has the name of the player who has it now, else its team's", () => {
  const nameFor = (team) => ownerOf(game({ team }), PLAYERS, 3)?.name;
  assert.deepEqual([0, 1, 2].map(nameFor), ["Ada", "Bot", undefined]);
});

test("a hill between the eye and the commander hides the name", () => {
  const viewer = { camera: { eye: [256, 80, 0] }, groundHeight: (x) => (x === 128 ? 60 : 0) };
  assert.ok(behindHill(viewer, [0, 20, 0]));
  assert.ok(!behindHill(viewer, [0, 60, 0]));
});

// Looks along z at the plane x, y, `scale` elmos to half the picture.
const facing = (scale) => ({
  ...game(),
  camera: { eye: [0, 1000, 0] },
  groundHeight: () => 0,
  viewProjection: [1 / scale, 0, 0, 0, 0, 1 / scale, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 1],
});
const PICTURE = { width: 400, height: 400 };

test("a name stands over its commander, smaller from afar", () => {
  const near = placeOf(facing(100), 3, [0, 0, 0], PICTURE);
  const far = placeOf(facing(2000), 3, [0, 0, 0], PICTURE);
  assert.ok(near.at[1] < 200 - 40 && far.at[1] < 200);
  assert.ok(near.size > far.size);
});

test("a commander outside the picture has no name", () => {
  assert.equal(placeOf(facing(100), 3, [500, 0, 0], PICTURE), null);
});

test("the names are on in a replay until they are switched off, and no part of a game", () => {
  const isOn = (options) => rangeSettings({ storage: null, ...options }).isOn("commandernames");
  const params = new URLSearchParams("commandernames=0");
  assert.ok(isOn({ replay: true }));
  assert.ok(!isOn({ replay: true, params }));
  assert.ok(!isOn({}));
});
