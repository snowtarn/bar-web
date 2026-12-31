import assert from "node:assert/strict";
import { test } from "node:test";
import { logWithoutPeople, namesInGame } from "./log-lines.mjs";

const cleaned = (line, names = []) => logWithoutPeople([line], names)[0];

test("chat is left out, a player's and a spectator's", () => {
  assert.equal(cleaned("[t=00:00:01.0][f=0000009] <carol> hello"), undefined);
  assert.equal(cleaned("[t=00:00:01.0][f=0000009] > hello"), undefined);
  assert.equal(cleaned("[t=00:00:01.0][f=0000009] [carol] hello", ["carol"]), undefined);
});

test("the engine's own lines stay, without the players' names", () => {
  const section = "[t=00:00:01.0][f=0000009] [Pathing] 12 ms";
  assert.equal(cleaned(section, ["carol"]), section);
  assert.equal(cleaned("carol [x] left", ["carol", "carol [x]"]), "(player) left");
  assert.equal(cleaned("carolina", ["carol"]), "carolina");
});

test("network addresses are left out", () => {
  assert.equal(
    cleaned("using client IP 203.0.113.9 and port 1"),
    "using client IP (address) and port 1",
  );
});

test("the names are ours, the room's and the engine's players'", () => {
  const lobby = { room: () => ({ members: [{ name: "amy" }] }) };
  const viewer = { players: () => [{ name: "bob" }] };
  assert.deepEqual(namesInGame({ self: "carol", viewer, lobby }), ["carol", "amy", "bob"]);
  assert.deepEqual(namesInGame({ self: null, viewer: null, lobby: null }), []);
});
