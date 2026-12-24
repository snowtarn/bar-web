import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, ProjectileInstances } from "./shot-instances.ts";
import {
  changedRuns,
  TRAIL_FLOATS,
  TrailFlag,
  TrailFloat,
  TrailInstances,
} from "./smoke-trails.ts";

function weapon(id: number, kind: number): WeaponDefInfo {
  return {
    id,
    present: true,
    harmless: false,
    nuclear: false,
    paralyser: false,
    damage: 0,
    kind,
    colour: [1, 1, 1],
    size: 2,
    thickness: 1,
    areaOfEffect: 8,
    range: 600,
    name: `w${id}`,
    model: "",
  };
}

// Weapon 0 a cannon (no trail), 1 a missile (smoke, 12 frames), 2 a torpedo (bubbles).
const WEAPONS = [
  weapon(0, ShotKind.Cannon),
  weapon(1, ShotKind.Missile),
  weapon(2, ShotKind.Torpedo),
];

interface Shot {
  weapon: number;
  born?: number;
  y?: number;
}

// Shots in slots 0.., keyframed at their birth, flying along +x at 10 elmos a frame.
function projectiles(shots: Shot[]): ProjectileInstances {
  const out = new ProjectileInstances(8);
  shots.forEach((s, slot) => {
    const at = slot * PROJECTILE_FLOATS;
    out.data.set([0, s.y ?? 100, 0], at + ProjectileFloat.position);
    out.data.set([10, 0, 0], at + ProjectileFloat.velocity);
    out.data[at + ProjectileFloat.frame] = s.born ?? 0;
    out.data[at + ProjectileFloat.born] = s.born ?? 0;
    out.words[at + ProjectileFloat.kindWeapon] = (WEAPONS[s.weapon]?.kind ?? 1) | (s.weapon << 16);
  });
  out.slots = shots.length;
  return out;
}

function trails(): TrailInstances {
  const t = new TrailInstances(64);
  t.setWeapons(WEAPONS);
  return t;
}

// Piece i's from x, to x and frame.
function piece(t: TrailInstances, i: number): { from: number; to: number; frame: number } {
  const at = i * TRAIL_FLOATS;
  return {
    from: t.data[at + TrailFloat.from] as number,
    to: t.data[at + TrailFloat.to] as number,
    frame: t.data[at + TrailFloat.frame] as number,
  };
}

test("a missile leaves a piece of smoke for each frame passed", () => {
  const t = trails();
  const shots = projectiles([{ weapon: 1 }]);
  t.update(shots, 0.5);
  t.update(shots, 3.2);
  assert.equal(t.written, 3);
  assert.deepEqual(piece(t, 0), { from: 0, to: 10, frame: 1 });
  assert.deepEqual(piece(t, 2), { from: 20, to: 30, frame: 3 });
});

test("only the first piece behind the launcher fades in", () => {
  const t = trails();
  t.update(projectiles([{ weapon: 1 }]), 2);
  assert.equal((t.words[TrailFloat.word] as number) & TrailFlag.first, TrailFlag.first);
  assert.equal((t.words[TRAIL_FLOATS + TrailFloat.word] as number) & TrailFlag.first, 0);
});

test("a shell leaves nothing", () => {
  const t = trails();
  t.update(projectiles([{ weapon: 0 }]), 5);
  assert.equal(t.written, 0);
});

test("a projectile first seen late gets at most its trail's lifetime of smoke", () => {
  const t = trails();
  t.update(projectiles([{ weapon: 1 }]), 100);
  assert.equal(t.written, 12);
  assert.equal(piece(t, 0).frame, 89);
});

test("a new projectile in the same slot starts a trail of its own", () => {
  const t = trails();
  t.update(projectiles([{ weapon: 1 }]), 2);
  t.update(projectiles([{ weapon: 1, born: 3 }]), 4);
  assert.equal(t.written, 3);
  assert.deepEqual(piece(t, 2), { from: 0, to: 10, frame: 4 });
});

/** The pieces of kind `flag` among all laid. */
const piecesOf = (t: TrailInstances, flag: number): number[] =>
  Array.from({ length: t.written }, (_, i) => i).filter(
    (i) => (t.words[i * TRAIL_FLOATS + TrailFloat.word] as number) & flag,
  );

test("a torpedo leaves bubbles under water and nothing above", () => {
  const under = trails();
  under.update(projectiles([{ weapon: 2, y: -20 }]), 30);
  const bubbles = piecesOf(under, TrailFlag.bubble).length;
  assert.ok(bubbles > 10 && bubbles < 30);
  const above = trails();
  above.update(projectiles([{ weapon: 2, y: 5 }]), 30);
  assert.equal(above.written, 0);
});

test("a torpedo's wake keeps to the way it came when it turns", () => {
  const t = trails();
  const shots = projectiles([{ weapon: 2, y: -20 }]);
  t.update(shots, 2);
  // the turn: from x 20 on it flies along z
  shots.data.set([20, -20, 0], ProjectileFloat.position);
  shots.data.set([0, 0, 10], ProjectileFloat.velocity);
  shots.data[ProjectileFloat.frame] = 2;
  t.update(shots, 3);
  const ends = piecesOf(t, TrailFlag.wake).map((i) => {
    const at = i * TRAIL_FLOATS + TrailFloat.to;
    return [t.data[at], t.data[at + 2]];
  });
  assert.deepEqual(ends, [
    [10, 0],
    [20, 0],
    [20, 10],
  ]);
});

test("a depth charge, which has no effect in BAR, leaves bubbles but no wake", () => {
  const t = new TrailInstances(64);
  t.setWeapons(WEAPONS, { w2: ["", 0] });
  t.update(projectiles([{ weapon: 2, y: -20 }]), 30);
  assert.equal(piecesOf(t, TrailFlag.wake).length, 0);
  assert.ok(piecesOf(t, TrailFlag.bubble).length > 0);
});

test("with wakes only a torpedo leaves its wake, no bubbles, and a missile nothing", () => {
  const t = trails();
  t.setWakesOnly(true);
  t.update(projectiles([{ weapon: 2, y: -20 }, { weapon: 1 }]), 10);
  assert.equal(t.written, 10);
  assert.equal(piecesOf(t, TrailFlag.wake).length, 10);
});

test("a restart empties the ring", () => {
  const t = trails();
  t.update(projectiles([{ weapon: 1 }]), 3);
  t.restart();
  assert.equal(t.drawn, 0);
});

test("the runs written wrap around the ring", () => {
  const runs = new Int32Array(4);
  assert.equal(changedRuns(60, 70, 64, runs), 2);
  assert.deepEqual([...runs], [60, 4, 0, 6]);
  assert.equal(changedRuns(0, 100, 64, runs), 1);
  assert.deepEqual([...runs.subarray(0, 2)], [0, 64]);
});
