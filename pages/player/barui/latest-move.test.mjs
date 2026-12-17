import assert from "node:assert/strict";
import { test } from "node:test";
import { createLatestMove } from "./latest-move.mjs";

// A ring the moves go into: `applied` follows the engine's draw tick (tick()).
function ring() {
  const lines = [];
  let written = 0;
  let applied = 0;
  const send = (line) => {
    lines.push(line);
    written++;
    return true;
  };
  const moves = createLatestMove({ send, written: () => written, applied: () => applied });
  return { moves, lines, tick: () => (applied = written) };
}

test("a move goes at once when none waits in the ring", () => {
  const { moves, lines } = ring();
  moves.offer("move 1 1");
  assert.deepEqual(lines, ["move 1 1"]);
});

test("moves before the engine's tick wait, and only the newest goes after it", () => {
  const { moves, lines, tick } = ring();
  moves.offer("move 1 1");
  moves.offer("move 2 2");
  moves.offer("move 3 3");
  assert.deepEqual(lines, ["move 1 1"]);
  tick();
  moves.flush();
  assert.deepEqual(lines, ["move 1 1", "move 3 3"]);
  assert.deepEqual(moves.counts, { offered: 3, sent: 2, replaced: 1 });
});

test("a dropped move is not sent", () => {
  const { moves, lines, tick } = ring();
  moves.offer("move 1 1");
  moves.offer("move 2 2");
  moves.drop();
  tick();
  moves.flush();
  assert.deepEqual(lines, ["move 1 1"]);
});

test("a move the full ring refused waits for the next flush", () => {
  let room = false;
  const lines = [];
  const moves = createLatestMove({
    send: (line) => room && lines.push(line) > 0,
    written: () => lines.length,
    applied: () => lines.length,
  });
  moves.offer("move 1 1");
  room = true;
  moves.flush();
  assert.deepEqual(lines, ["move 1 1"]);
});
