import assert from "node:assert/strict";
import { test } from "node:test";
import { loadShare, playerLines, playerText, progressWatch, reportingLoad } from "./load-room.mjs";

const player = (name, more = {}) => ({ name, kind: "player", ready: true, ...more });

test("a player is named, ours marked, with the download it waits for", () => {
  assert.equal(playerText(player("Amy"), "Tobias"), "Amy");
  assert.equal(playerText(player("Tobias"), "Tobias"), "Tobias (you)");
  assert.equal(playerText(player("Amy", { files: 45.7 }), "Tobias"), "Amy · downloading 45 %");
  assert.equal(playerText(player("Amy", { files: 100 }), "Tobias"), "Amy");
});

test("the players and AIs are listed, the watchers are not", () => {
  const room = {
    me: "Tobias",
    members: [player("Tobias"), { name: "Bo", kind: "spectator" }, { name: "BARb", kind: "ai" }],
  };
  assert.deepEqual(playerLines(room), [
    { text: "Tobias (you)", me: true },
    { text: "BARb", me: false },
  ]);
});

test("once the game runs, a player is shown with its load", () => {
  assert.equal(playerText(player("Amy", { loading: 40 }), "Tobias", true), "Amy · loading 40 %");
  assert.equal(playerText(player("Amy", { loading: 100 }), "Tobias", true), "Amy · loaded");
  assert.equal(playerText(player("Amy", { loading: 40 }), "Tobias", false), "Amy");
});

test("a room moves when a player's line changes", () => {
  const progressed = progressWatch();
  const moves = ["Amy · loading 5 %", "Amy · loading 5 %", "Amy · loading 10 %"];
  assert.deepEqual(
    moves.map((text) => progressed([{ text }])),
    [false, false, true],
  );
});

test("a load's share is its stages', each an equal part", () => {
  assert.equal(loadShare([{ fill: 1 }, { fill: 0.5 }, { fill: 0 }, { fill: 0 }]), 37);
  assert.equal(loadShare([]), 0);
});

test("the room is told of the load in steps, and of its end", () => {
  const told = [];
  const screen = { update: () => {}, remove: () => {} };
  const reporting = reportingLoad(screen, async (share) => told.push(share));
  const at = (...fills) => ({ stages: fills.map((fill) => ({ fill })) });
  for (const snap of [at(0, 0), at(0.02, 0), at(0.2, 0), at(0.22, 0), at(1, 1)])
    reporting.update(snap);
  reporting.remove();
  assert.deepEqual(told, [0, 10, 99, 100]);
});
