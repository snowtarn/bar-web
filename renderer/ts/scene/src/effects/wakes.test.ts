import assert from "node:assert/strict";
import { test } from "node:test";
import type { UnitDefInfo } from "../reader/records.ts";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { frameOf, type TestUnit } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";
import { WAKE_LOOKS } from "./wake-looks.ts";
import { isDue, pieceSpots, placeAgo, Wakes, type WakeTable } from "./wakes.ts";
import { WATER_PARTICLE_CAPACITY, WaterParticles } from "./water-particles.ts";

const SEA = { heights: new Float32Array(4).fill(-10), width: 2, height: 2, squareSize: 8 };
const LAND = { ...SEA, heights: new Float32Array(4).fill(20) };
const NOWHERE: ShownSight = { allyTeam: 0, sees: () => false, owns: () => false };
/** A camera that has everything in the picture. */
const VIEW = {
  viewProjection: Float32Array.from({ length: 16 }, (_, i) => (i === 15 ? 1e6 : 0)),
  pixelsPerUnit: 1e9,
};
const TABLE: WakeTable = {
  ship: [["waterwake-tiny", "stern", "steady"]],
  hover: [["hover-wake-tiny", "wake", "rest"]],
  sub: [],
};
const SAILING = 0.5;
const TANK = 0; // (1: the ship)
const HOVER = 2;
const SUB = 3;

const def = (name: string, about: Partial<UnitDefInfo> = {}) =>
  ({
    name,
    building: false,
    canFly: false,
    footprintX: 24,
    footprintZ: 24,
    height: 30,
    ...about,
  }) as UnitDefInfo;

interface Game {
  ground?: typeof SEA;
  hasWater?: boolean;
  table?: WakeTable | null;
  cloaked?: boolean;
  /** The unit in frame f. */
  unit(f: number): Partial<TestUnit>;
}
/** A tank wading along x at one elmo a frame. */
const wading = (f: number) => ({ def: TANK, x: 1000 + f, y: -5 });

/** Reads frames from..to of a game with one unit into a set of wakes. */
function read(game: Game, from: number, to: number): Wakes {
  const wakes = new Wakes(game.ground ?? SEA, game.hasWater);
  wakes.setDefs(["tank", "ship", "hover_scav", "sub"].map((name) => def(name)));
  if (game.table !== null) wakes.setTable(game.table ?? TABLE);
  const mirror = new UnitMirror();
  for (let f = from; f <= to; f++) {
    mirror.apply(frameOf(f, [{ id: 1, x: 0, ...game.unit(f) }]));
    wakes.advance(mirror, () => game.cloaked ?? false);
  }
  return wakes;
}

function shown(wakes: Wakes, time: number, sight = FULL_SIGHT): WaterParticles {
  const out = new WaterParticles();
  wakes.build(time, sight, VIEW, out);
  return out;
}
const ringsAt = (game: Game, time: number) => shown(read(game, 1, time), time).count;

test("a tank wading leaves a ring every 12 frames, for as long as it shows", () => {
  const { span } = WAKE_LOOKS["waterwake-tiny"];
  assert.equal(ringsAt({ unit: wading }, 203), Math.ceil(span / 12)); // the latest just laid
});

test("no ring where low ground is not under water", () => {
  assert.equal(ringsAt({ unit: wading, hasWater: false }, 100), 0);
});

test("no ring on land, under water, while it rests, is built or is cloaked", () => {
  assert.equal(ringsAt({ unit: wading, ground: LAND }, 100), 0);
  assert.equal(ringsAt({ unit: (f) => ({ ...wading(f), y: 3 }) }, 100), 0);
  assert.equal(ringsAt({ unit: (f) => ({ ...wading(f), y: -40 }) }, 100), 0);
  assert.equal(ringsAt({ unit: () => wading(0) }, 100), 0);
  assert.equal(ringsAt({ unit: (f) => ({ ...wading(f), built: 100 }) }, 100), 0);
  assert.equal(ringsAt({ unit: wading, cloaked: true }, 100), 0);
});

/** A unit moving along x at the surface. */
const afloat = (def: number, speed: number) => (f: number) => ({ def, x: 1000 + f * speed, y: 0 });

test("a ship leaves foam at its stern every 6 frames", () => {
  const wakes = new Wakes(SEA);
  wakes.setDefs([def("ship")]);
  wakes.setTable(TABLE);
  wakes.modelLoaded(0, new Map([["stern", { x: 0, z: -40 }]]));
  const mirror = new UnitMirror();
  const heading = Math.PI / 2; // along x
  for (const f of [10, 11]) {
    mirror.apply(frameOf(f, [{ id: 1, def: 0, heading, x: 500 + f * SAILING }]));
    wakes.advance(mirror, () => false);
  }
  const { data, count } = shown(wakes, 11);
  assert.equal(count, 10); // 55 frames long
  // the latest was laid now, 40 elmos behind, give or take the ring's own 4
  assert.ok(Math.abs((data[0] as number) - (505.5 - 40)) <= 4, `${data[0]}`);
});

test("a hovercraft at rest makes rings, a moving one none of those", () => {
  assert.ok(ringsAt({ unit: afloat(HOVER, 0) }, 60) > 0);
  assert.equal(ringsAt({ unit: afloat(HOVER, 1) }, 60), 0);
});

test("a ship's bow splashes twice as it bobs once, on every other frame", () => {
  const due = Array.from({ length: 72 }, (_, n) => n).filter((n) => isDue("bow", n));
  assert.deepEqual(due, [12, 14, 16, 18, 20, 22, 48, 50, 52, 54, 56, 58]);
});

test("a piece is where its parents' offsets put it", () => {
  const spots = pieceSpots({
    parents: Int32Array.of(-1, 0),
    offsets: Float32Array.of(1, 2, 3, 10, 20, 30),
    pieceNames: ["base", "stern"],
  });
  assert.deepEqual(spots.get("stern"), { x: 11, z: 33 });
});

test("submarines leave nothing, and nothing does before the table is in", () => {
  assert.equal(ringsAt({ unit: (f) => ({ ...wading(f), def: SUB }) }, 100), 0);
  assert.equal(ringsAt({ unit: wading, table: null }, 100), 0);
});

test("rings out of sight are not shown", () => {
  assert.equal(shown(read({ unit: wading }, 1, 100), 100, NOWHERE).count, 0);
});

test("two frames after a jump the wake is the one that playing there would have laid", () => {
  const played = shown(read({ unit: wading }, 1, 200), 200);
  const jumped = shown(read({ unit: wading }, 199, 200), 200);
  const byPlace = ({ data, count }: WaterParticles) =>
    Array.from({ length: count }, (_, i) => Math.round((data[i * 12] as number) * 10)).sort();
  assert.ok(played.count > 0);
  assert.deepEqual(byPlace(jumped), byPlace(played));
});

test("a frame published twice after a jump does not cost the wake laid back", () => {
  const wakes = new Wakes(SEA);
  wakes.setDefs([def("tank")]);
  wakes.setTable(TABLE);
  const mirror = new UnitMirror();
  for (const f of [199, 199, 200]) {
    mirror.apply(frameOf(f, [{ id: 1, ...wading(f) }]));
    wakes.advance(mirror, () => false);
  }
  assert.ok(shown(wakes, 200).count > 3);
});

test("a turning unit's earlier places are on its arc", () => {
  const radius = 100;
  const at = (f: number) => ({
    id: 1,
    x: radius * Math.sin(f * 0.02),
    heading: Math.PI / 2 + f * 0.02,
  });
  const mirror = new UnitMirror();
  mirror.apply(frameOf(99, [at(99)]));
  mirror.apply(frameOf(100, [at(100)]));
  // (the test's units have no z: the arc's z runs from where the unit is)
  mirror.previous[6] = radius * (Math.cos(99 * 0.02) - Math.cos(100 * 0.02));
  const place = new Float32Array(2);
  placeAgo(mirror, 1, 50, place);
  assert.ok(Math.abs((place[0] as number) - at(50).x) < 1.5, `${place[0]}`);
});

test("the foam behind twenty tanks allocates nothing per ring", () => {
  const wakes = new Wakes(SEA);
  wakes.setDefs([def("tank")]);
  wakes.setTable(TABLE);
  const mirror = new UnitMirror();
  for (const f of [199, 200]) {
    const tanks = Array.from({ length: 20 }, (_, id) => ({ ...wading(f), id }));
    mirror.apply(frameOf(f, tanks));
    wakes.advance(mirror, () => false);
  }
  const out = new WaterParticles();
  let time = 200;
  const bytes = bytesPerCall(
    () => {
      time = 200 + ((time + 0.13) % 1);
      out.clear();
      wakes.build(time, FULL_SIGHT, VIEW, out);
    },
    5000,
    160,
  );
  assert.ok(out.count > 80, `${out.count} rings`);
  assert.ok(bytes < 2 * out.count, `${bytes} bytes per frame`);
});

test("a model that loads matches only its own wakes", () => {
  let looks = 0;
  const watched = def("tank");
  Object.defineProperty(watched, "building", { get: () => ++looks < 0 });
  const wakes = new Wakes(SEA);
  wakes.setDefs([watched, def("ship")]);
  wakes.setTable(TABLE);
  const before = looks;
  wakes.modelLoaded(1, new Map());
  assert.equal(looks, before);
});

test("what a hiding unit left is shown to its own side alone", () => {
  const wakes = read({ unit: afloat(1, 1) }, 1, 100);
  const shownTo = (owner: boolean, hides: boolean) => {
    const out = new WaterParticles();
    const sight = { sees: () => true, owns: () => owner };
    wakes.build(100, sight, VIEW, out, (id) => hides && id === 1);
    return out.count > 0;
  };
  assert.ok(shownTo(false, false));
  assert.ok(!shownTo(false, true));
  assert.ok(shownTo(true, true));
});

test("with too many rings for the room there is, the oldest are left out and splashes have theirs", () => {
  const wakes = new Wakes(SEA);
  wakes.setDefs([def("tank")]);
  wakes.setTable(TABLE);
  const mirror = new UnitMirror(1200);
  for (const f of [199, 200]) {
    const tanks = Array.from({ length: 1200 }, (_, id) => ({ ...wading(f), id }));
    mirror.apply(frameOf(f, tanks));
    wakes.advance(mirror, () => false);
  }
  assert.equal(shown(wakes, 200).count, WATER_PARTICLE_CAPACITY / 2);
});

test("in the low preset a ring too small to see is left out", () => {
  const wakes = read({ unit: wading }, 1, 100);
  const out = new WaterParticles();
  out.full = false;
  const { reach } = WAKE_LOOKS["waterwake-tiny"];
  const far = { ...VIEW, pixelsPerUnit: (2 * 1e6) / reach }; // two pixels
  wakes.build(100, FULL_SIGHT, far, out);
  assert.equal(out.count, 0);
  assert.ok(reach < 50, `${reach}`);
});
