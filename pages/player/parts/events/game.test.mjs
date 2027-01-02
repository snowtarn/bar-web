import assert from "node:assert/strict";
import { test } from "node:test";
import { Game } from "./game.mjs";

const player = (number, side, more = {}) => ({
  ...{ player: number, side, name: `Player${number}`, colour: "#0000ff", startName: null },
  ...more,
});

function gameOf(topics) {
  const game = new Game();
  for (const [topic, fields] of Object.entries(topics)) game.hear(topic, fields);
  return game;
}

test("the time told and the game's frames go over into each other", () => {
  const game = gameOf({ time: { seconds: 33.33, firstFrame: 100, moment: null } });
  assert.equal(game.frame, 1100);
  assert.equal(game.secondsOf(1100), 1000 / 30);
});

test("a player who has left keeps the name they started with", () => {
  const left = player(0, 0, { name: "Player 1", startName: "Ann" });
  const { names } = gameOf({ players: { players: [left, player(1, 1)] } });
  assert.deepEqual([0, 1, 7].map(names.teamName), ["Ann", "Player1", "Player 8"]);
});

test("the teams are listed by side", () => {
  const game = gameOf({ players: { players: [player(0, 1), player(2, 0), player(1, 0)] } });
  assert.deepEqual(
    game.teams().map((t) => t.team),
    [1, 2, 0],
  );
});
