import assert from "node:assert/strict";
import { test } from "node:test";
import { Seen } from "../../../renderer/ts/scene/dist/index.js";
import { behindHill, commanders, owner } from "./commander-tags.mjs";
import { rangeSettings } from "./range-settings.mjs";

test("the name follows the current team and only a visible commander has one", () => {
  let team = 0;
  let seen = Seen.Visible;
  const viewer = {
    units: {
      count: 2,
      id: (i) => i + 2,
      def: (id) => id,
      alive: (id) => id === 3,
      team: () => team,
    },
    unitDefs: { 3: { commander: true } },
    teams: [
      { id: 0, colour: [1, 0, 0] },
      { id: 1, name: "Bot", colour: [0, 1, 0] },
    ],
    sight: { seen: () => seen },
  };
  const players = [
    { team: 0, spectator: true, name: "Observer" },
    { team: 0, name: "Ada" },
  ];
  assert.deepEqual(commanders(viewer), [3]);
  assert.equal(owner(viewer, players, 2), null);
  assert.deepEqual(owner(viewer, players, 3), { name: "Ada", colour: "rgb(255, 0, 0)" });
  team = 1;
  assert.equal(owner(viewer, players, 3).name, "Bot");
  for (seen of [Seen.Hidden, Seen.Radar, Seen.Ghost]) assert.equal(owner(viewer, players, 3), null);
});

test("a hill between the eye and the commander hides the label", () => {
  const viewer = { camera: { eye: [256, 80, 0] }, groundHeight: (x) => (x === 128 ? 60 : 0) };
  assert.ok(behindHill(viewer, 0, 20, 0));
  assert.ok(!behindHill(viewer, 0, 60, 0));
});

test("commander names are optional on replay pages", () => {
  assert.ok(rangeSettings({ replay: true, storage: null }).isOn("commandernames"));
  const params = new URLSearchParams("commandernames=0");
  assert.ok(!rangeSettings({ replay: true, storage: null, params }).isOn("commandernames"));
  assert.ok(!rangeSettings({ storage: null }).isOn("commandernames"));
});
