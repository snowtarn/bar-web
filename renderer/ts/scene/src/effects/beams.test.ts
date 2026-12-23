import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENT_RECORD_WORDS, EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { BEAM_CAPACITY, BEAM_FLOATS, BeamFloat, BeamInstances } from "./beams.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";

const EPOCH = 1;
const LASTS = 3; // frames each event lasts
const WEAPON: WeaponDefInfo = {
  id: 0,
  present: true,
  harmless: false,
  nuclear: false,
  paralyser: false,
  damage: 0,
  kind: ShotKind.Beam,
  colour: [1, 0, 0],
  size: 2,
  thickness: 1, // fades over 3 frames
  areaOfEffect: 5.5,
  range: 100,
  name: "beam",
  model: "",
};

interface Shot {
  frame: number;
  x?: number;
  end?: number;
  unit?: number;
  kind?: number;
  epoch?: number;
  team?: number;
}

function events(shots: Shot[]): EventCopy {
  const copy = new EventCopy(Math.max(1, shots.length));
  shots.forEach(
    ({ frame, x = 0, end = 50, unit = 7, kind = ShotKind.Beam, epoch = EPOCH, team = 0 }, i) => {
      const at = i * EVENT_RECORD_WORDS;
      copy.words[at + EventWord.frame] = frame;
      copy.words[at + EventWord.typeKindWeapon] = EventType.Beam | (kind << 8);
      copy.floats[at + EventWord.position] = x;
      copy.floats[at + EventWord.vector] = end;
      copy.words[at + EventWord.unitId] = unit;
      copy.words[at + EventWord.teamFlagsDuration] = (LASTS << 16) | team;
      copy.words[at + EventWord.epoch] = epoch;
    },
  );
  copy.count = shots.length;
  return copy;
}

function beamsOf(...shots: Shot[]): BeamInstances {
  const beams = new BeamInstances();
  beams.setWeapons([WEAPON]);
  beams.takeEvents(events(shots), EPOCH);
  return beams;
}

// One value of every beam drawn at `time`.
function drawn(
  beams: BeamInstances,
  time: number,
  value: number,
  sight: ShownSight = FULL_SIGHT,
): number[] {
  beams.build(time, sight);
  return Array.from(
    { length: beams.count },
    (_, i) => beams.data[i * BEAM_FLOATS + value] as number,
  );
}

test("a weapon firing frame after frame is one beam, with its latest ends", () => {
  const beams = beamsOf({ frame: 10 }, { frame: 11, x: 2 }, { frame: 12, x: 4, end: 60 });
  assert.deepEqual(drawn(beams, 12, BeamFloat.start), [4]);
  assert.deepEqual(drawn(beams, 12, BeamFloat.end), [60]);
});

test("two mounts, two units and two places far apart are beams of their own", () => {
  assert.equal(drawn(beamsOf({ frame: 10 }, { frame: 10, x: 5 }), 10, 0).length, 2);
  assert.equal(drawn(beamsOf({ frame: 10 }, { frame: 11, unit: 8 }), 11, 0).length, 2);
  assert.equal(drawn(beamsOf({ frame: 10 }, { frame: 11, x: 30 }), 11, 0).length, 2);
});

test("each of two mounts goes on from the nearer beam", () => {
  const beams = beamsOf({ frame: 10 }, { frame: 10, x: 10 }, { frame: 11, x: 11 });
  assert.deepEqual(drawn(beams, 11, BeamFloat.start), [0, 11]);
});

test("a beam shows from its first frame, at full strength while it lasts, then fades and is gone", () => {
  const beams = beamsOf({ frame: 10 });
  const strength = (time: number) => drawn(beams, time, BeamFloat.strength);
  assert.deepEqual(strength(9.5), []);
  assert.deepEqual(strength(10), [1]);
  assert.deepEqual(strength(13), [1]);
  assert.deepEqual(strength(14.5), [0.5]);
  assert.deepEqual(strength(16), []);
});

test("a beam read ahead of the time drawn stays shown", () => {
  const beams = beamsOf({ frame: 10 }, { frame: 11 });
  assert.deepEqual(drawn(beams, 10.2, BeamFloat.strength), [1]);
});

test("a beam that hits has a glow at its end; one that reaches its range has none", () => {
  const [hit] = drawn(beamsOf({ frame: 10, end: 50 }), 10, BeamFloat.hit);
  assert.ok((hit as number) > 0);
  assert.deepEqual(drawn(beamsOf({ frame: 10, end: 100 }), 10, BeamFloat.hit), [0]);
});

test("a beam from out of sight is not drawn", () => {
  const beams = beamsOf({ frame: 10 }, { frame: 10, x: 40 });
  beams.build(10, { allyTeam: 1, sees: (x) => x > 20, owns: () => false });
  assert.equal(beams.count, 1);
});

test("lightning and events of another epoch are not taken; a restart forgets the beams", () => {
  const beams = beamsOf({ frame: 10, kind: ShotKind.Lightning }, { frame: 10, epoch: 2 });
  assert.equal(drawn(beams, 10, 0).length, 0);
  const others = beamsOf({ frame: 10 });
  others.restart();
  assert.equal(drawn(others, 10, 0).length, 0);
});

test("with no room left the longest unseen beam goes", () => {
  const shots = Array.from({ length: BEAM_CAPACITY + 1 }, (_, i) => ({
    frame: i === 0 ? 9 : 10,
    unit: i,
    x: i,
  }));
  const starts = drawn(beamsOf(...shots), 10, BeamFloat.start);
  assert.equal(starts.length, BEAM_CAPACITY);
  assert.ok(!starts.includes(0));
});

test("an enemy's beam ends where the sight does, without the glow of its hit", () => {
  const sight = { allyTeam: 1, sees: (x: number) => x < 20, owns: (team: number) => team === 1 };
  const enemys = () => beamsOf({ frame: 10, end: 64, team: 2 });
  const own = () => beamsOf({ frame: 10, end: 64, team: 1 });
  assert.deepEqual(drawn(enemys(), 10, BeamFloat.end, sight), [16]);
  assert.deepEqual(drawn(enemys(), 10, BeamFloat.hit, sight), [0]);
  assert.deepEqual(drawn(own(), 10, BeamFloat.end, sight), [64]);
});
