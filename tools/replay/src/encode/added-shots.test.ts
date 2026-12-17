import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { InterfaceReader } from "../../../../renderer/ts/scene/src/reader/interface-reader.ts";
import {
  PROJECTILE_RECORD_WORDS,
  ProjectileFlags,
  ProjectileWord,
} from "../../../../renderer/ts/scene/src/reader/layout.ts";
import { ProjectileCopy } from "../../../../renderer/ts/scene/src/reader/shot-copies.ts";
import { type AddedShot, addShots } from "./added-shots.ts";

const FIXTURE = new URL(
  "../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

const ROCKET: AddedShot = {
  weapon: "armrock_missile", // the fixture's weapon 1, a missile with a model
  team: 1,
  position: [100, 50, 200],
  velocity: [4, 0, 3],
};

// The fixture with `shots` added at frame 9, read back.
function readAfter(shots: AddedShot[]): { reader: InterfaceReader; copy: ProjectileCopy } {
  const block = new Uint8Array(readFileSync(FIXTURE));
  addShots(block, 9, shots);
  const reader = new InterfaceReader(block.buffer, 0);
  const copy = new ProjectileCopy(reader.projectileCapacity);
  reader.readProjectiles(copy);
  return { reader, copy };
}

test("an added shot is a live projectile of its weapon in the slot after those in use", () => {
  const before = readAfter([]).copy.slotsInUse;
  const { copy } = readAfter([ROCKET]);
  assert.equal(copy.slotsInUse, before + 1);
  const w = before * PROJECTILE_RECORD_WORDS;
  const packed = copy.words[w + ProjectileWord.kindTeamWeapon] as number;
  assert.equal(packed >>> 16, 1); // the weapon
  assert.equal((packed >>> 8) & 0xff, 1); // the team
  assert.ok(((copy.words[w + ProjectileWord.flags] as number) & ProjectileFlags.Live) !== 0);
  assert.deepEqual(
    Array.from(copy.floats.subarray(w + ProjectileWord.position, w + ProjectileWord.position + 3)),
    [100, 50, 200],
  );
});

test("a weapon the block does not have, or no room, is refused", () => {
  assert.throws(
    () => readAfter([{ ...ROCKET, weapon: "nosuch" }]),
    /no weapon definition named nosuch/,
  );
  assert.throws(() => readAfter(Array(9).fill(ROCKET)), /no room/);
});
