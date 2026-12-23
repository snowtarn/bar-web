import assert from "node:assert/strict";
import { test } from "node:test";
import { teamNames } from "./team-names.mjs";

const EASY = { ai: "BARb", profile: "easy" };
const EXPERT = { ai: "BARb", profile: "hard_aggressive" };

test("an AI's name holds no comma, so that a list of names reads as one name each", () => {
  assert.deepEqual(teamNames({ playerName: "Player", ais: [EASY] }), ["Player", "BARb easy"]);
});

test("several AIs are numbered", () => {
  assert.deepEqual(teamNames({ playerName: "Player", ais: [EASY, EXPERT] }), [
    "Player",
    "BARb easy 1",
    "BARb hard aggressive 2",
  ]);
});
