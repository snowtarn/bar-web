import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { againstDemo, againstReference, gameEnd, lastSharedFrame } from "./checksums.ts";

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
    "first mismatch at frame 20: recorded 000000ff, computed 000000bb",
  ]);
  assert.deepEqual(wrong.desync, { frame: 20, recorded: "000000ff", computed: "000000bb" });
});

const PLAYED: [number, number, number] = [10, 0, 0xaa];

test("frames the engine did not play after the game's end are not missed", () => {
  const verdict = againstDemo(run, expected([PLAYED, [40, 0, 1], [40, 1, 1]]), 25);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.lines, [
    "demo checksums: 1, matched: 1, missing: 0, mismatched: 0",
    "not played after the game's end at frame 25: 2 checksums",
  ]);
});

test("a frame missing up to the game's end fails", () => {
  assert.equal(againstDemo(run, expected([PLAYED, [25, 0, 1]]), 25).ok, false);
});

test("a checksum that differs fails, after the game's end too", () => {
  assert.equal(againstDemo(run, expected([PLAYED, [30, 0, 0xff]]), 25).ok, false);
});

function runWithLog(...lines: string[]): string {
  const dir = tempDir();
  writeFileSync(join(dir, "engine.log"), `${lines.join("\n")}\n`);
  return dir;
}

test("the game's end is the frame of the recorder's line", () => {
  const dir = runWithLog(
    "[t=00:00:50.1][f=0000090] <player> [Recorder] game over, recording ends",
    "[t=00:00:58.2][f=0019006] [Recorder] game over, recording ends: 19006 frames, 9 bytes",
  );
  assert.equal(gameEnd(dir), 19006);
});

test("without the recorder's line no frame is after the game's end", () => {
  assert.equal(gameEnd(runWithLog("[t=00:00:58.2][f=0019006] quitting")), Infinity);
  assert.equal(gameEnd(tempDir()), Infinity);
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
