import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraPose, cameraSamples, chatLines } from "./messages.ts";

const camera = (frame: number, player: number, px: number, pz = 100) => ({
  frame,
  player,
  mode: "spring",
  state: { px, pz, py: 0, dist: 2000, dx: 0, dy: -0.8, dz: -0.6 },
});

test("chat lines carry the sender's name, the channel and the text", () => {
  const messages = [
    { frame: 5, player: 0, to: "allies", text: "push mid" },
    { frame: 7, player: 255, to: "all", text: "game paused" },
  ];
  assert.deepEqual(chatLines(messages, new Map([[0, "Alice"]])), [
    { frame: 5, from: "Alice", to: "allies", text: "push mid" },
    { frame: 7, from: "server", to: "all", text: "game paused" },
  ]);
});

test("a camera looking north and down is yaw 0 with its pitch from the direction", () => {
  const pose = cameraPose({ px: 10, pz: 20, dist: 300, dx: 0, dy: -0.8, dz: -0.6 });
  assert.deepEqual(pose?.slice(0, 4), [10, 20, 300, 0]);
  assert.ok(Math.abs((pose?.[4] as number) - Math.asin(0.8)) < 1e-9);
  assert.equal(cameraPose({ px: 1 }), null);
});

test("cameras keep the last state of each second, only players asked for, only when moved", () => {
  const messages = [
    camera(0, 0, 100),
    camera(10, 0, 200),
    camera(40, 0, 210), // a new second, but hardly moved from 200
    camera(70, 0, 900),
    camera(75, 3, 500), // a spectator
  ];
  const samples = cameraSamples(messages, new Set([0]));
  assert.deepEqual(
    samples[0]?.map((s) => [s[0], s[1]]),
    [
      [10, 200],
      [70, 900],
    ],
  );
  assert.equal(samples[3], undefined);
});
