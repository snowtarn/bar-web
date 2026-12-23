import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EventRecord,
  EventRingHeader,
  EventType,
  ExplosionEventFlags,
  FeatureEventFlags,
  Flags,
  FrameSlotHeader,
  Header,
  TableHeader,
  TeamStateHeader,
  UnitRecord,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../../renderer/ts/scene/dist/interface.js";
import { AdditionsRemover } from "./additions.ts";
import type { Patch, RawFrame } from "./raw.ts";

// Where this made-up block has its parts.
const SLOTS = 1024;
const SLOT_BYTES = 256;
const WEAPONS = 2048;
const TEAM_STATES = 3072;
const EVENTS = 4096;

type Fields = Record<number, number>; // 32-bit words by offset

function patch(offset: number, bytes: number, fields: Fields = {}): Patch {
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer);
  for (const [at, value] of Object.entries(fields)) view.setUint32(Number(at), value, true);
  return { offset, bytes: out };
}

const header = () =>
  patch(0, Header.bytes, {
    [Header.frameSlotOffset]: SLOTS,
    [Header.frameSlotCount]: 2,
    [Header.frameSlotBytes]: SLOT_BYTES,
    [Header.weaponDefsOffset]: WEAPONS,
    [Header.teamStatesOffset]: TEAM_STATES,
    [Header.eventsOffset]: EVENTS,
  });

const ring = () =>
  patch(EVENTS, EventRingHeader.bytes, {
    [EventRingHeader.capacity]: 8,
    [EventRingHeader.recordBytes]: EventRecord.bytes,
    [EventRingHeader.recordsOffset]: EventRingHeader.bytes,
  });

/** What is left of `changed` in a recording's first frame. */
function cleared(changed: Patch): Patch {
  const patches = [header(), ring(), changed];
  const raw: RawFrame = {
    frame: 0,
    recordBytes: 0,
    record: new Uint8Array(0),
    patches,
    tracks: [],
  };
  return new AdditionsRemover().apply(raw).patches[2] as Patch;
}

function units(...flags: number[]): Patch {
  const first = FrameSlotHeader.bytes;
  const slot = patch(SLOTS + SLOT_BYTES, first + flags.length * UnitRecord.bytes, {
    [FrameSlotHeader.recordsOffset]: first,
  });
  for (const [i, value] of flags.entries())
    slot.bytes[first + i * UnitRecord.bytes + UnitRecord.flags] = value;
  return slot;
}

function event(type: number, flags: number): Patch {
  const record = patch(EVENTS + EventRingHeader.bytes + EventRecord.bytes, EventRecord.bytes);
  record.bytes[EventRecord.type] = type;
  record.bytes[EventRecord.flags] = flags;
  return record;
}

test("units are no longer stunned or cloaked, and keep their other flags", () => {
  const recorded = units(Flags.Stunned | Flags.BeingBuilt, Flags.Cloaked | Flags.Created);
  assert.deepEqual(cleared(recorded), units(Flags.BeingBuilt, Flags.Created));
});

test("weapons lose their damage and the paralyser flag only", () => {
  const first = TableHeader.bytes;
  const table = (flags: number, damage: number) =>
    patch(WEAPONS, first + WeaponDefRecord.bytes, {
      [TableHeader.recordsOffset]: first,
      [first + WeaponDefRecord.flags]: flags,
      [first + WeaponDefRecord.damage]: damage,
    });
  const recorded = table(WeaponFlags.Present | WeaponFlags.Paralyser, 123);
  assert.deepEqual(cleared(recorded), table(WeaponFlags.Present, 0));
});

test("the team states lose the wind", () => {
  const states = (wind: number) =>
    patch(TEAM_STATES, TeamStateHeader.bytes, {
      [TeamStateHeader.frame]: 5,
      [TeamStateHeader.wind]: wind,
      [TeamStateHeader.wind + 8]: wind,
    });
  assert.deepEqual(cleared(states(77)), states(0));
});

test("explosions lose their flag, other events keep theirs", () => {
  const explosion = event(EventType.Explosion, ExplosionEventFlags.SeenByAll);
  assert.deepEqual(cleared(explosion), event(EventType.Explosion, 0));
  const removed = event(EventType.Feature, FeatureEventFlags.Removed);
  assert.deepEqual(cleared(removed), event(EventType.Feature, FeatureEventFlags.Removed));
});
