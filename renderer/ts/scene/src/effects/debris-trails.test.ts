import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { thrown } from "../testing/debris.ts";
import { alive, nowhere, ofKind, play } from "../testing/fire-particles.ts";
import { DebrisTrails, heatOf, pathAt } from "./debris-trails.ts";
import { FireKind } from "./fire-particles.ts";
import { Fires } from "./fires.ts";
import { pieceSeed } from "./shards.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";

const BORN = 100;
const GRAVITY = -0.14;
const FLAT_MAP = { heights: new Float32Array(4).fill(20), width: 2, height: 2, squareSize: 8 };
/** Bytes an update may allocate, however many pieces fly. */
const BUDGET = 200;

const trailsOf = (pieces: ProjectileInstances): Fires => {
  const trails = new DebrisTrails(FLAT_MAP);
  trails.follow(pieces);
  return new Fires([trails]);
};

// The path of a piece as the engine moves it, by frame: place and step (x y z each).
function flight(frames: number): number[][] {
  const path = [[400, 60, 400, 2, 5, -1]];
  for (let f = 1; f <= frames; f++) {
    const [x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0] = path[f - 1] as number[];
    const [sx, sy, sz] = [vx * 0.997, (vy + GRAVITY) * 0.997, vz * 0.997];
    path.push([x + sx, y + sy, z + sz, sx, sy, sz]);
  }
  return path;
}

// A piece whose latest keyframe, of its frame `age`, is taken from `path`, with `gain` in height.
function corrected(path: number[][], age: number, gain?: number): ProjectileInstances {
  const piece = thrown({ born: BORN });
  const [x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0] = path[age] as number[];
  const before = path[age - 1] as number[];
  piece.data.set([x, y, z, BORN + age, vx, vy, vz, BORN], 0);
  const change = [vx - (before[3] ?? 0), gain ?? vy - (before[4] ?? 0), vz - (before[5] ?? 0)];
  piece.data.set(change, ProjectileFloat.acceleration);
  return piece;
}

const slotsWhere = (burns: boolean) =>
  Array.from({ length: 60 }, (_, slot) => slot).filter(
    (slot) => heatOf(pieceSeed(BORN, slot)) > 0 === burns,
  );

test("every piece smokes, about three in ten burn", () => {
  const fires = trailsOf(thrown({ born: BORN, slots: 60 }));
  play(fires, BORN, BORN + 20);
  const particles = alive(fires, BORN + 20);
  assert.ok(ofKind(particles, FireKind.trailSmoke).length > 60);
  assert.ok(ofKind(particles, FireKind.trailFlame).length > 0);
  const burning = slotsWhere(true).length;
  assert.ok(burning > 8 && burning < 28, `${burning} of 60 burn`);
});

test("a particle starts where the piece was in its frame", () => {
  const fires = trailsOf(thrown({ born: BORN }));
  play(fires, BORN, BORN + 20);
  for (const { born, x, y } of alive(fires, BORN + 20)) {
    assert.ok(Math.abs(x - (400 + born - BORN)) <= 0.5);
    assert.ok(Math.abs(y - (60 + 2 * (born - BORN)) - 0.5) <= 0.5);
  }
});

test("after a seek the trail is the one laid while playing", () => {
  const pieces = thrown({ born: BORN, slots: 5 });
  const played = trailsOf(pieces);
  play(played, BORN, BORN + 30);
  const sought = trailsOf(pieces);
  sought.update(BORN + 30);
  assert.ok(alive(played, BORN + 30).length > 0);
  assert.deepEqual(alive(sought, BORN + 30), alive(played, BORN + 30));
});

test("nothing is laid while time stands still", () => {
  const fires = trailsOf(thrown({ born: BORN, slots: 5 }));
  fires.update(BORN + 10);
  const { reads } = fires;
  fires.update(BORN + 10);
  assert.equal(fires.reads, reads);
});

test("the path before a keyframe is the one the engine moved the piece along", () => {
  const path = flight(60);
  const out = new Float32Array(6);
  pathAt(corrected(path, 60).data, 0, -50, out);
  (path[10] as number[]).forEach((v, i) => {
    assert.ok(Math.abs((out[i] as number) - v) < 0.1, `${i}: ${out[i]}, not ${v}`);
  });
});

test("the path before a bounce is not known: nothing is laid there", () => {
  const fires = trailsOf(corrected(flight(30), 30, 8));
  fires.update(BORN + 30);
  assert.deepEqual([...new Set(alive(fires, BORN + 30).map((p) => p.born))], [BORN + 30]);
});

test("under the ground, out of sight and in the low preset there is none", () => {
  const buried = trailsOf(thrown({ born: BORN, y: -100 }));
  buried.update(BORN + 20);
  assert.deepEqual(alive(buried, BORN + 20), []);

  const pieces = thrown({ born: BORN, slots: 5 });
  const unseen = trailsOf(pieces);
  unseen.update(BORN + 20);
  assert.deepEqual(alive(unseen, BORN + 20, nowhere), []);

  const low = trailsOf(pieces);
  low.full = false;
  low.update(BORN + 20);
  assert.equal(low.drawn, 0);
});

test("laying the trails allocates nothing", () => {
  const pieces = thrown({ born: BORN, slots: 40 });
  const fires = trailsOf(pieces);
  let time = BORN;
  const bytes = bytesPerCall(
    () => {
      // the pieces fly on: each frame is their eleventh
      for (let slot = 0; slot < 40; slot++) {
        const at = slot * PROJECTILE_FLOATS;
        pieces.data[at + ProjectileFloat.born] = time - 10;
        pieces.data[at + ProjectileFloat.frame] = time - 10;
      }
      fires.update(time++);
    },
    20_000,
    BUDGET,
  );
  assert.ok(bytes < BUDGET, `${bytes} bytes per update, budget ${BUDGET}`);
});
