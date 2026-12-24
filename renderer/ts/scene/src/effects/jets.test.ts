import assert from "node:assert/strict";
import { test } from "node:test";
import { PALETTE_FLOATS, PaletteStore } from "../models/palette-store.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { bytesPerCall, FRAME_CALLS } from "../testing/alloc-meter.ts";
import { frameOf, type TestUnit } from "../testing/frames.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { JET_FLOATS, Jets, type JetUnits } from "./jets.ts";

const FIGHTER = 1;
const SCAVENGER = 2;
const UNIT = 5;
const TABLE = { armfig: [["thrust", 7, 50, 0.7, 0.4, 0.1]] } as const;
const def = (name: string) => ({ name }) as UnitDefInfo;

// The engine is the model's second piece, 10 behind its middle.
function palette(): PaletteStore {
  const store = new PaletteStore(2);
  const place = [0, 0, 0, 1, 0, 0, -10, 0];
  store.data.set([...place, ...place], PALETTE_FLOATS);
  return store;
}

function jets(): Jets {
  const j = new Jets();
  j.setDefs([undefined, def("armfig"), def("armfig_scav")] as UnitDefInfo[]);
  j.setTable(TABLE);
  for (const d of [FIGHTER, SCAVENGER]) j.modelLoaded(d, ["base", "thrust"]);
  return j;
}

// The flames of one unit that was at height 100 and is, one frame later, as `now` has it.
function flames(now: Partial<TestUnit> = {}, shown = true): number[] {
  const mirror = new UnitMirror(8);
  const unit = { id: UNIT, def: FIGHTER, x: 0, y: 100 };
  mirror.apply(frameOf(1, [unit]));
  mirror.apply(frameOf(2, [{ ...unit, ...now }]));
  const units: JetUnits = {
    mirror,
    poses: { baseOf: () => 0 },
    palette: palette(),
    shown: () => shown,
  };
  const j = jets();
  j.build(units, 1);
  return [...j.data.subarray(0, j.count * JET_FLOATS)].map((v) => Math.round(v * 100) / 100 + 0);
}

const lengthOf = (flame: number[]) => flame[7];

test("a flame starts at the engine and points backwards", () => {
  assert.deepEqual(flames(), [0, 100, -10, 7, 0, 0, -1, 50, 0.7, 0.4, 0.1, 0]);
});

test("it is longer while the unit rises and shorter while it sinks", () => {
  assert.equal(lengthOf(flames({ y: 101 })), 75);
  assert.equal(lengthOf(flames({ y: 110 })), 100);
  assert.equal(lengthOf(flames({ y: 90 })), 33);
});

test("a unit that is not shown, not built or crashing has none", () => {
  assert.deepEqual(flames({}, false), []);
  assert.deepEqual(flames({ built: 30000 }), []);
  assert.deepEqual(flames({ health: 0 }), []);
});

test("the scavengers' aircraft burn purple", () => {
  assert.deepEqual(flames({ def: SCAVENGER }).slice(8, 11), [0.6, 0.12, 0.7]);
});

test("a model that loads leaves the other models' flames as they were", () => {
  const j = new Jets();
  let read = 0;
  const counted = {
    get name() {
      read++;
      return "armfig";
    },
  } as UnitDefInfo;
  j.setTable(TABLE);
  j.setDefs([undefined, counted, def("armfig_scav")] as UnitDefInfo[]);
  j.modelLoaded(FIGHTER, ["thrust"]);
  read = 0;
  j.modelLoaded(SCAVENGER, ["thrust"]);
  assert.equal(read, 0);
});

test("there is room for every flame of the units there are", () => {
  const mirror = new UnitMirror(1024);
  mirror.apply(
    frameOf(
      1,
      Array.from({ length: 600 }, (_, id) => ({ id, def: FIGHTER, x: 0 })),
    ),
  );
  const j = jets();
  j.reserveFor(mirror);
  assert.ok(j.data.length >= 600 * JET_FLOATS);
});

test("the flames of a hundred aircraft allocate nothing per aircraft", () => {
  const units = Array.from({ length: 100 }, (_, id) => ({ id, def: FIGHTER, x: 0, y: 100 }));
  const mirror = new UnitMirror(units.length);
  mirror.apply(frameOf(1, units));
  mirror.apply(
    frameOf(
      2,
      units.map((unit) => ({ ...unit, y: 101 })),
    ),
  );
  const shown = { mirror, poses: { baseOf: () => 0 }, palette: palette(), shown: () => true };
  const j = jets();
  let alpha = 0;
  const bytes = bytesPerCall(
    () => {
      alpha = (alpha + 0.13) % 1;
      j.build(shown, alpha);
    },
    FRAME_CALLS,
    units.length,
  );
  assert.equal(j.count, units.length);
  assert.ok(bytes < units.length, `${bytes} bytes per frame`);
});
