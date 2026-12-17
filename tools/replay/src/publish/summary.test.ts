import assert from "node:assert/strict";
import { test } from "node:test";
import { countKinds, gameSize, peakUnits } from "./summary.ts";

const team = (t: number, allyTeam: number) => ({ team: t, allyTeam, name: `p${t}` });

test("an even game is written 8v8, an uneven one by its sizes", () => {
  assert.equal(gameSize([team(0, 0), team(1, 1)]), "1v1");
  assert.equal(gameSize([team(0, 0), team(1, 0), team(2, 1)]), "2v1");
});

test("the peak adds the teams' units of the same bin", () => {
  assert.equal(
    peakUnits([
      [1, 5, 2],
      [1, 1, 9],
    ]),
    11,
  );
});

test("events are counted by kind, in order of name", () => {
  assert.deepEqual(countKinds([{ kind: "nuke" }, { kind: "commander-died" }, { kind: "nuke" }]), {
    "commander-died": 1,
    nuke: 2,
  });
});
