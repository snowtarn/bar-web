import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraPose, cameraSamples, chatLines, sideData } from "./message-model.mjs";

const look = (frame, player, px, pz, dist = 1000) => ({
  frame,
  player,
  state: { px, pz, dist, dx: 0, dy: -1, dz: 0 },
});

test("chat lines name their sender; the server and unknown players get a name too", () => {
  const names = new Map([[0, "Alice"]]);
  const chat = [
    { frame: 1, player: 0, to: "all", text: "hi" },
    { frame: 2, player: 255, to: "all", text: "paused" },
    { frame: 3, player: 7, to: "allies", text: "?" },
  ];
  assert.deepEqual(
    chatLines(chat, names).map((l) => l.from),
    ["Alice", "server", "player 7"],
  );
});

test("a camera looking straight down has pitch π/2", () => {
  const [x, z, d, , pitch] = cameraPose({ px: 1, pz: 2, dist: 3, dx: 0, dy: -1, dz: 0 });
  assert.deepEqual([x, z, d], [1, 2, 3]);
  assert.ok(Math.abs(pitch - Math.PI / 2) < 1e-9);
  assert.equal(cameraPose({ px: 1 }), null);
});

test("cameras keep the last state of each second, and only when it moved", () => {
  const samples = cameraSamples(
    [look(0, 1, 100, 100), look(10, 1, 200, 100), look(40, 1, 210, 100), look(70, 1, 900, 100)],
    new Set([1]),
  );
  assert.deepEqual(
    samples[1].map((s) => [s[0], s[1]]),
    [
      [10, 200],
      [70, 900],
    ],
  );
});

test("spectators' cameras are left out", () => {
  const players = [
    { id: 0, name: "Alice", team: 0, spectator: false },
    { id: 1, name: "Bob", team: 0, spectator: true },
  ];
  const side = sideData({ chat: [], cameras: [look(0, 0, 1, 1), look(0, 1, 1, 1)] }, players);
  assert.deepEqual(side.cameras.players, [{ player: 0, name: "Alice", team: 0 }]);
  assert.deepEqual(Object.keys(side.cameras.samples), ["0"]);
});
