import assert from "node:assert/strict";
import { test } from "node:test";
import { endWays, nearEnd, nextLine, pauseAtEnd, playThisMap, winnerOf } from "./replay-end.mjs";

const PLAY = "https://bar.example/play";

test("Play this map leads to Play with the replay's map, when Play has it", () => {
  assert.equal(playThisMap(PLAY, "Hooked_1.1.1"), `${PLAY}?map=hooked`);
  assert.equal(playThisMap(PLAY, "some_map_play_has_not"), null);
  assert.equal(playThisMap(null, "hooked_1.1.1"), null);
});

test("Watch again comes first; the list and Play only where there are such pages", () => {
  const again = () => {};
  const labels = (pages) => endWays({ again, ...pages }).map((w) => w.label);
  assert.deepEqual(labels({ home: "/replays", play: `${PLAY}?map=hooked` }), [
    "Watch again",
    "All replays",
    "Play this map",
  ]);
  assert.deepEqual(labels({ home: null, play: null }), ["Watch again"]);
});

test("the next replay is offered after Watch again, and said which it is", () => {
  const next = { id: "a", map: "Isidis crack 1.1", size: "1v1", durationS: 461, href: "/w/a" };
  const ways = endWays({ again: () => {}, home: "/replays", play: null, next });
  assert.deepEqual(ways[1], { label: "Next replay", href: "/w/a", opens: "a" });
  assert.equal(nextLine(next), "Next: Isidis crack 1.1, 1v1, 7:41");
  assert.equal(nextLine({ ...next, size: "" }), "Next: Isidis crack 1.1, 7:41");
});

test("the winner is the only side left: a lone player by name, more players as their team", () => {
  const player = (name, allyTeam) => ({ name, allyTeam });
  const duel = [player("Amy", 0), player("Bo", 1)];
  assert.equal(winnerOf({ players: duel, out: [0] }), "Bo");
  assert.equal(winnerOf({ players: [...duel, player("Cy", 1)], out: [0] }), "Team 2");
  assert.equal(winnerOf({ players: duel, out: [] }), null);
  assert.equal(winnerOf({ players: duel, out: [0, 1] }), null);
  assert.equal(winnerOf({ players: [...duel, player("Cy", 2)], out: [0] }), null);
});

test("the end is near half a minute before it, sooner in the game at a higher speed", () => {
  const at = (frame, speed) =>
    nearEnd({ last: 3000, perSecond: 30, frame: () => frame, speed: () => speed });
  assert.equal(at(2000, 1), false);
  assert.equal(at(2100, 1), true);
  assert.equal(at(1200, 2), true);
});

test("the end pauses playback at its speed, once", () => {
  const calls = [];
  let paused = false;
  const transport = {
    paused: () => paused,
    speed: () => 4,
    setPlayback: (speed, pause) => {
      calls.push([speed, pause]);
      paused = pause;
    },
  };
  pauseAtEnd(transport);
  pauseAtEnd(transport);
  assert.deepEqual(calls, [[4, true]]);
});
