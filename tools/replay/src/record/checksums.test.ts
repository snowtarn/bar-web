import assert from "node:assert/strict";
import { test } from "node:test";
import { againstDemo, againstReference, lastSharedFrame } from "./checksums.ts";

const run = new Map([
  [10, 0xaa],
  [20, 0xbb],
  [30, 0xcc],
]);
const expected = (demo: [number, number, number][]) => ({
  replay: "",
  map: "",
  engineVersion: "",
  lastFrame: 30,
  demo,
});

test("every checksum the players reported must match the run's", () => {
  assert.equal(
    againstDemo(
      run,
      expected([
        [10, 0, 0xaa],
        [20, 1, 0xbb],
      ]),
    ).ok,
    true,
  );
  const wrong = againstDemo(
    run,
    expected([
      [10, 0, 0xaa],
      [20, 1, 0xff],
      [40, 0, 1],
    ]),
  );
  assert.equal(wrong.ok, false);
  assert.deepEqual(wrong.lines, [
    "demo checksums: 3, matched: 1, missing: 1, mismatched: 1",
    "first mismatch at frame 20",
  ]);
});

test("a player out of sync in the game itself is named, and the run still reproduces it", () => {
  const verdict = againstDemo(
    run,
    expected([
      [10, 0, 0xaa],
      [10, 1, 0xaa],
      [10, 2, 0xff],
    ]),
  );
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.lines.slice(1), [
    "player 2 was out of sync in the game itself: 1 checksums, frames 10 to 10",
  ]);
});

test("a replay without checksums verifies nothing", () => {
  assert.equal(againstDemo(run, expected([])).ok, false);
});

test("a reference run must be the same up to the given frame", () => {
  assert.equal(againstReference(run, new Map([...run, [40, 1]]), 30).ok, true);
  assert.deepEqual(
    againstReference(
      run,
      new Map([
        [10, 0xaa],
        [20, 0xbc],
      ]),
      30,
    ).lines,
    ["DIFFER at frame 20: 187 against 188"],
  );
});

test("a reference run that quit before the replay's last frame's checksum is still the same", () => {
  const reference = new Map([...run].slice(0, -1));
  const last = Math.max(...run.keys());
  assert.equal(againstReference(run, reference, last).ok, false);
  assert.equal(againstReference(run, reference, lastSharedFrame({ lastFrame: last })).ok, true);
});
