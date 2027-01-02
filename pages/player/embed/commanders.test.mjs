import assert from "node:assert/strict";
import { test } from "node:test";
import { commandersBySide } from "./commanders.mjs";

const COMMANDER = 0;
const PLAYERS = [
  { team: 0, allyTeam: 0 },
  { team: 1, allyTeam: 1 },
  { team: 2, allyTeam: 1 },
];

// `units`: [team, def] of each that is alive.
function counts(units) {
  const view = {
    count: units.length,
    id: (i) => i,
    team: (i) => units[i][0],
    def: (i) => units[i][1],
  };
  const unitDefs = [{ commander: true }, { commander: false }];
  return commandersBySide(PLAYERS, { units: view, unitDefs }).map((side) => side.commanders);
}

test("a side's commanders are those of all its players", () => {
  assert.deepEqual(
    counts([
      [0, COMMANDER],
      [1, COMMANDER],
      [2, COMMANDER],
    ]),
    [1, 2],
  );
});

test("a commander counts for whom it belongs to now, and a side can have none", () => {
  assert.deepEqual(
    counts([
      [1, COMMANDER],
      [1, COMMANDER],
    ]),
    [0, 2],
  );
});

test("other units, decoys among them, and those of nobody who plays are not counted", () => {
  assert.deepEqual(
    counts([
      [0, 1],
      [3, COMMANDER],
    ]),
    [0, 0],
  );
});
