import assert from "node:assert/strict";
import { test } from "node:test";
import { parentsOf, parsePieceDump, pieceErrors, rotationDegrees } from "./engine-piece-dump.ts";

const LOG = [
  "[f=0006739] [Recorder] pieceDump 6739 unit 12 def 34 armpw pos 1.0000 2.0000 3.0000 pieces 2",
  "[f=0006739] [Recorder] pieceDumpWeapon 6739 unit 12 weapon 0 aimFrom 1 muzzle 1 target 9.0 8.0 7.0 " +
    "muzzlePos 1.0 2.0 3.0 wantedDir 0.6 0.0 0.8 angleGood 1",
  "[f=0006739] [Recorder] pieceDumpPiece 6739 unit 12 piece 0 base parent -1 visible 1 pos 0 0 0 " +
    "rot 0 0 0 q 0 0 0 1 t 0 0 0",
  "[f=0006739] [Recorder] pieceDumpPiece 6739 unit 12 piece 1 turret parent 0 visible 0 pos 0 4 0 " +
    "rot 0 1.5 0 q 0 0.6816388 0 0.7316889 t 0 4 0",
  "[f=0006739] [Recorder] pieceDump 6739 done: 1 units of 80",
  "an unrelated line",
];

test("reads a unit, its weapon and its pieces from the log", () => {
  const unit = parsePieceDump(LOG).get(6739)?.get(12);
  assert.ok(unit);
  assert.deepEqual([unit.def, unit.name, unit.pieceCount, unit.pos], [34, "armpw", 2, [1, 2, 3]]);
  assert.deepEqual(unit.weapons[0]?.target, [9, 8, 7]);
  assert.equal(unit.weapons[0]?.angleGood, true);
  const turret = unit.pieces[1];
  assert.deepEqual([turret?.name, turret?.parent, turret?.visible], ["turret", 0, false]);
  assert.deepEqual(turret?.rot, [0, 1.5, 0]);
  assert.deepEqual([...parentsOf(unit)], [-1, 0]);
});

test("reads the unit's speed where the line has it", () => {
  const line = "[Recorder] pieceDump 9 unit 5 def 7 corkorg pos 1 2 3 speed 1.2500 pieces 40";
  const unit = parsePieceDump([line]).get(9)?.get(5);
  assert.deepEqual([unit?.speed, unit?.pieceCount], [1.25, 40]);
  assert.ok(Number.isNaN(parsePieceDump(LOG).get(6739)?.get(12)?.speed));
});

test("the angle between rotations ignores the quaternion's sign", () => {
  assert.equal(rotationDegrees([0, 0, 0, 1], [0, 0, 0, -1]), 0);
  assert.ok(
    Math.abs(rotationDegrees([0, 0, 0, 1], [0, Math.SQRT1_2, 0, Math.SQRT1_2]) - 90) < 1e-9,
  );
});

test("compares composed transforms piece by piece", () => {
  const unit = parsePieceDump(LOG).get(6739)?.get(12);
  assert.ok(unit);
  const composed = Float32Array.from([
    0, 0, 0, 1, 0, 0, 0, 0, 0, -0.6816388, 0, 0.7316889, 0, 4, 1, 0,
  ]);
  const [base, turret] = pieceErrors(unit, composed);
  assert.deepEqual([base?.degrees, base?.elmos], [0, 0]);
  assert.ok(Math.abs((turret?.degrees ?? 0) - 171.9) < 0.1); // turned the other way: 2 × 1.5 rad
  assert.ok(Math.abs((turret?.elmos ?? 0) - 1) < 1e-6);
});
