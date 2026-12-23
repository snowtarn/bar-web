import assert from "node:assert/strict";
import { test } from "node:test";
import { Flags } from "../reader/layout.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { frameOf } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { PastWakes } from "./past-wakes.ts";
import { FULL_SIGHT } from "./sight-watch.ts";
import { Wakes, type WakeTable } from "./wakes.ts";
import { WATER_PARTICLE_FLOATS, WaterParticles } from "./water-particles.ts";

const SEA = { heights: new Float32Array(4).fill(-10), width: 2, height: 2, squareSize: 8 };
const VIEW = {
  viewProjection: Float32Array.from({ length: 16 }, (_, i) => (i === 15 ? 1e6 : 0)),
  pixelsPerUnit: 1e9,
};
const TABLE: WakeTable = { ship: [["waterwake-tiny", "", "steady"]] };
const SHIP = { name: "ship", building: false, canFly: false } as UnitDefInfo;
const TANK = { name: "tank", height: 20, footprintX: 32, footprintZ: 32 } as UnitDefInfo;
const TARGET = 240;
const STEP = 6;

/** A ship that goes faster from frame 198 on: no way back from the target alone finds its wake. */
const shipAt = (f: number) => frameOf(f, [{ id: 1, def: 0, x: f + 3 * Math.max(0, f - 198) }]);

const newWakes = (table: WakeTable | null = TABLE): Wakes => {
  const wakes = new Wakes(SEA);
  wakes.setDefs([SHIP, TANK]);
  if (table) wakes.setTable(table);
  return wakes;
};

function played(): Wakes {
  const wakes = newWakes();
  const mirror = new UnitMirror();
  for (let f = 0; f <= TARGET; f++) {
    mirror.apply(shipAt(f));
    wakes.advance(mirror, () => false);
  }
  return wakes;
}

/** The frames before the target as a seek gives them. */
const before = () =>
  Array.from({ length: TARGET / STEP }, (_, i) => {
    const { frame, unitCount, words } = shipAt(i * STEP);
    return { frame, unitCount, words };
  });

function soughtIn(wakes: Wakes, source: PastWakes["source"] = before): PastWakes {
  const past = new PastWakes(wakes);
  past.source = source;
  past.jumped(TARGET);
  past.lay(shipAt(TARGET));
  return past;
}

function rings(wakes: Wakes): number[] {
  const out = new WaterParticles();
  wakes.build(TARGET, FULL_SIGHT, VIEW, out);
  return Array.from(out.data.subarray(0, out.count * WATER_PARTICLE_FLOATS), Math.round);
}

test("after a jump the foam is where playing up to there leaves it", () => {
  const wakes = newWakes();
  soughtIn(wakes);
  assert.ok(rings(played()).length > 0);
  assert.deepEqual(rings(wakes), rings(played()));
});

test("without frames from before the jump there is none", () => {
  const wakes = newWakes();
  soughtIn(wakes, null);
  assert.deepEqual(rings(wakes), []);
});

test("a table that comes in later lays it too, unless time has passed", () => {
  const wakes = newWakes(null);
  const past = soughtIn(wakes);
  wakes.setTable(TABLE);
  past.again();
  past.lay(shipAt(TARGET));
  assert.deepEqual(rings(wakes), rings(played()));

  past.lay(shipAt(TARGET + 1));
  wakes.restart();
  past.again();
  past.lay(shipAt(TARGET + 1));
  assert.deepEqual(rings(wakes), []);
});

/** The rings after a jump behind a wading tank that is cloaked in the frames `cloaked` says. */
function ringsOfTank(cloaked: (frame: number) => boolean): number[] {
  const tankAt = (f: number) =>
    frameOf(f, [{ id: 1, def: 1, x: f, y: -5, flags: cloaked(f) ? Flags.Cloaked : 0 }]);
  const wakes = newWakes();
  const past = new PastWakes(wakes);
  past.source = () => before().map(({ frame }) => tankAt(frame));
  past.jumped(TARGET);
  past.lay(tankAt(TARGET));
  return rings(wakes);
}

test("a tank leaves foam where it waded in sight, not where it was cloaked", () => {
  const always = ringsOfTank(() => false).length;
  const cloakedBefore = ringsOfTank((f) => f < 200).length;
  const cloakedNow = ringsOfTank((f) => f === TARGET).length;
  assert.ok(cloakedBefore > 0 && cloakedBefore < cloakedNow && cloakedNow <= always);
  assert.deepEqual(
    ringsOfTank(() => true),
    [],
  );
});
