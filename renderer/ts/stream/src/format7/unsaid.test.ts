// What a recording says only if its recorder did (stunned and cloaked units, the weapons' damage, who
// sees an explosion, the wind): read where it is there, and nothing where it is not.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRecord,
  ExplosionEventFlags,
  Flags,
  Header,
  TeamStateHeader,
  UnitRecord,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../scene/dist/interface.js";
import { REGION_FIELDS } from "../block/block-layout.ts";
import { ChunkReader7 } from "./chunk.ts";
import { ColumnReader, ColumnWriter, SchemaWriter } from "./columns.ts";
import { readRecords } from "./records.ts";
import { TYPE_TABLES } from "./start-tables.ts";

const FRAMES = 4;
const TEAM_STATES = REGION_FIELDS.indexOf(Header.teamStatesOffset);
const float = (value: number) => new Uint32Array(Float32Array.of(value).buffer)[0] as number;

/** A file with these columns, as they are. */
function part(columns: Record<string, number[]>): ColumnReader {
  const schema = new SchemaWriter();
  const c = new ColumnWriter(schema, () => ({ encoding: "varint", group: 0 }));
  for (const [name, values] of Object.entries(columns)) c.put(name, values);
  return new ColumnReader(schema.columns, c.finish());
}

/** The frames of a chunk with a unit, a team and an explosion in frame 1, and `more` columns. */
function framesWith(more: Record<string, number[]>) {
  const base = part({
    "unit.id": [7],
    "team.made": [0],
    "event.frame": [1],
    "event.type": [1],
    ...more,
  });
  const reader = new ChunkReader7(part({}), base, { firstFrame: 0, frames: FRAMES, worldFrame: 0 });
  return Array.from({ length: FRAMES }, () => reader.next());
}

const unitFlags = (more: Record<string, number[]>) =>
  framesWith(more).map((f) => new Uint8Array(f.units.buffer)[UnitRecord.flags]);

const explosionFlags = (more: Record<string, number[]>) =>
  new Uint8Array(framesWith(more)[1]?.events.buffer as ArrayBuffer)[EventRecord.flags];

/** The wind along x in the frames that give the teams' resources, by frame. */
const windX = (more: Record<string, number[]>) =>
  framesWith(more).flatMap((f, t) =>
    f.regions
      .filter((r) => r.region === TEAM_STATES)
      .map((r) => [t, new Float32Array(r.words.buffer)[TeamStateHeader.wind / 4]]),
  );

function weaponWith(more: Record<string, number[]>): DataView {
  const weapons = TYPE_TABLES.find((t) => t.name === "weaponType");
  assert.ok(weapons);
  return new DataView(readRecords(part(more), weapons, 1).buffer);
}

test("a unit is stunned or cloaked from the frame that says so", () => {
  const stunned = {
    "unit.stunned.frame": [1, 3],
    "unit.stunned.row": [0, 0],
    "unit.stunned.value": [1, 0],
  };
  assert.deepEqual(unitFlags(stunned), [0, Flags.Stunned, Flags.Stunned, 0]);
  assert.deepEqual(unitFlags({ "unit.cloaked": [1] }), Array(FRAMES).fill(Flags.Cloaked));
});

test("no unit is stunned or cloaked in a recording that does not say", () => {
  assert.deepEqual(unitFlags({}), Array(FRAMES).fill(0));
});

test("an explosion is seen by all where the recording says so", () => {
  assert.equal(explosionFlags({ "event.seenByAll": [1] }), ExplosionEventFlags.SeenByAll);
  assert.equal(explosionFlags({}), 0);
});

test("the wind holds until it is another one", () => {
  const wind = {
    "wind.frame": [0, 2],
    "wind.x": [5, 6].map(float),
  };
  assert.deepEqual(windX(wind), [
    [0, 5],
    [2, 6],
  ]);
});

test("there is no wind in a recording that does not say", () => {
  assert.deepEqual(windX({}), [[0, 0]]);
});

test("a weapon has its damage and paralyses where the recording says so", () => {
  const known = weaponWith({ "weaponType.damage": [float(2500)], "weaponType.paralyser": [1] });
  assert.equal(known.getFloat32(WeaponDefRecord.damage, true), 2500);
  assert.equal(known.getUint32(WeaponDefRecord.flags, true), WeaponFlags.Paralyser);
  const silent = weaponWith({});
  assert.equal(silent.getFloat32(WeaponDefRecord.damage, true), 0);
  assert.equal(silent.getUint32(WeaponDefRecord.flags, true), 0);
});
