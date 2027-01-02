import assert from "node:assert/strict";
import { test } from "node:test";
import { unitReporter } from "./unit-reports.mjs";

// A player and a viewer, and what the viewer was told.
function pair() {
  const told = [];
  const player = { states: [], unitStates: () => player.states };
  const viewer = { epoch: { restarts: 0 }, setUnitStates: (states) => told.push(states) };
  return { player, viewer, told, report: unitReporter(player, viewer) };
}

test("the viewer is told of a change once", () => {
  const { player, told, report } = pair();
  report();
  player.states = [{ id: 5, paralysis: 0.5, cloaked: false }];
  report();
  report();
  assert.deepEqual(told, [[], player.states]);
});

test("the viewer is told again after a jump in time", () => {
  const { player, viewer, told, report } = pair();
  report();
  viewer.epoch = { restarts: 1 };
  report();
  assert.deepEqual(told, [player.states, player.states]);
});
