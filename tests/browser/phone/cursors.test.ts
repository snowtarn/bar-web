import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeCursors } from "./cursors.ts";

// A run where everything went as it should; each test spoils one thing.
const good = () => ({
  requestsOff: { requests: 0, bytes: 0 },
  requestsOn: { requests: 3, bytes: 20_000 },
  all: { count: 3, players: [0, 1, 9], layerShown: true },
  team: { count: 2, players: [0, 1] },
  allies: { 0: 0, 1: 0, 9: 1 } as Record<number, number>,
  after: { layerShown: false },
  off: {},
  on: {},
});

test("a run that fetched nothing while off, drew, and followed the team's view passes", () => {
  assert.equal(judgeCursors(good()).passed, true);
});

test("a fetch while cursors were off fails", () => {
  const run = { ...good(), requestsOff: { requests: 1, bytes: 0 } };
  assert.equal(judgeCursors(run).checks.nothingFetchedWhileOff, false);
});

test("another ally team's cursor in a team's view fails", () => {
  const run = { ...good(), team: { count: 3, players: [0, 1, 9] } };
  assert.equal(judgeCursors(run).checks.teamViewShowsOnlyThatTeam, false);
});
