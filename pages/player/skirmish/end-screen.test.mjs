import assert from "node:assert/strict";
import { test } from "node:test";
import { endText, standingLines } from "./end-screen.mjs";

test("the card says who won and when", () => {
  assert.deepEqual(endText("won", "12:03"), {
    title: "Victory",
    line: "Every enemy team is out. Game time 12:03.",
  });
  assert.equal(endText("lost", "6:12").title, "Defeat");
  assert.equal(endText("ended", "0:40").title, "Game closed");
});

test("the standings name each ally team's members and whether it is out", () => {
  const standing = [
    { allyTeam: 0, teams: [0, 1], out: false },
    { allyTeam: 1, teams: [2], out: true },
  ];
  assert.deepEqual(standingLines(standing, ["Player", "SimpleAI 1", "BARb, hard 2"]), [
    "Your team (Player, SimpleAI 1): alive",
    "Team 2 (BARb, hard 2): out",
  ]);
});

test("a side without a name is named as a player, not as a team", () => {
  assert.deepEqual(standingLines([{ allyTeam: 1, teams: [2], out: false }], []), [
    "Team 2 (Player 3): alive",
  ]);
});
