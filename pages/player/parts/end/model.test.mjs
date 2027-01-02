import assert from "node:assert/strict";
import { test } from "node:test";
import { endWays, nearEnd, nextLine, winnerName } from "./model.mjs";

const NEXT = { id: "a", map: "Isidis crack 1.1", size: "1v1", durationS: 461, href: "/w/a" };

test("Watch again comes first, then the next replay, then the other pages", () => {
  const pages = [{ label: "All replays", href: "/replays" }];
  const labels = (more) => endWays({ again: () => {}, ...more }).map((way) => way.label);
  assert.deepEqual(labels({ next: NEXT, pages }), ["Watch again", "Next replay", "All replays"]);
  assert.deepEqual(labels({}), ["Watch again"]);
});

test("the next replay is said by its map, size and length", () => {
  assert.equal(nextLine(NEXT), "Next: Isidis crack 1.1, 1v1, 7:41");
  assert.equal(nextLine({ ...NEXT, size: "" }), "Next: Isidis crack 1.1, 7:41");
});

test("the winner is a lone player by name, more players as their team", () => {
  const player = (startName, side) => ({ startName, side });
  const players = [player("Amy", 0), player("Bo", 1), player("Cy", 1), player(null, 2)];
  const name = (winner) => winnerName({ winner }, { players });
  assert.deepEqual([0, 1, 2, null].map(name), ["Amy", "Team 2", "Team 3", null]);
});

test("the end is near half a minute before it, sooner in the game at a higher speed", () => {
  const at = (seconds, speed) => nearEnd({ length: 100, seconds, speed });
  assert.deepEqual([at(66, 1), at(70, 1), at(40, 2)], [false, true, true]);
});
