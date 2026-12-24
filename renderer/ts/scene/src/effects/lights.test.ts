import assert from "node:assert/strict";
import { test } from "node:test";
import { LightView } from "../frame/light-view.ts";
import { EVENT_RECORD_WORDS, EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { EventCopy } from "../reader/shot-copies.ts";
import { BeamInstances } from "./beams.ts";
import type { Flash } from "./light-looks.ts";
import {
  burning,
  calmBurning,
  FLASH_CAPACITY,
  LIGHT_FLOATS,
  LightFloat,
  LightInstances,
} from "./lights.ts";
import { ProjectileFloat, ProjectileInstances } from "./shot-instances.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";

const EPOCH = 1;
const BORN = 100;
const CANNON = 0;
const LASER = 1;
const LIGHTNING = 2;
const NUKE = 3;
const TEAM = 3;
const FLAT_GROUND = { heights: new Float32Array(9), width: 3, height: 3, squareSize: 1000 };
const BLIND: ShownSight = { allyTeam: 1, sees: () => false, owns: () => false };

const weapon = (id: number, kind: number): WeaponDefInfo => ({
  id,
  present: true,
  harmless: false,
  nuclear: false,
  paralyser: false,
  damage: 0,
  kind,
  colour: [1, 0.5, 0.2],
  size: 2.5,
  thickness: 1,
  areaOfEffect: 60,
  range: 500,
  name: `arm_${id}`,
  model: "",
});

// A view of the ground from 0 to 2,000 along both axes.
function wideView(): LightView {
  const view = new LightView();
  view.area.set([1000, 1000, 1 / 1000, 1 / 1000]);
  return view;
}

interface Event {
  type: number;
  weapon: number;
  kind: number;
  x?: number;
  y?: number;
  end?: number;
}

function eventAt(
  { type, weapon: id, kind, x = 500, y = 0, end = 0 }: Event,
  frame = BORN,
): EventCopy {
  const copy = new EventCopy(1);
  copy.words[EventWord.frame] = frame;
  copy.words[EventWord.epoch] = EPOCH;
  copy.words[EventWord.typeKindWeapon] = type | (kind << 8) | (id << 16);
  copy.words[EventWord.teamFlagsDuration] = TEAM | (3 << 16);
  copy.floats.set([x, y, 500], EventWord.position);
  copy.floats.set([end, y, 500], EventWord.vector);
  copy.count = 1;
  assert.ok(copy.words.length >= EVENT_RECORD_WORDS);
  return copy;
}

function shell(): ProjectileInstances {
  const shots = new ProjectileInstances(1);
  shots.data.set([500, 20, 500, BORN, 10, 0, 0, BORN], ProjectileFloat.position);
  shots.words[ProjectileFloat.kindWeapon] = ShotKind.Cannon | (CANNON << 16);
  shots.slots = 1;
  return shots;
}

class Scene {
  readonly lights = new LightInstances(FLAT_GROUND, wideView());
  readonly beams = new BeamInstances();
  shots = new ProjectileInstances(1);

  constructor(...events: Event[]) {
    const weapons = [
      weapon(CANNON, ShotKind.Cannon),
      weapon(LASER, ShotKind.Beam),
      weapon(LIGHTNING, ShotKind.Lightning),
      { ...weapon(NUKE, ShotKind.Starburst), nuclear: true },
    ];
    this.lights.setWeapons(weapons);
    this.beams.setWeapons(weapons);
    for (const event of events) {
      this.lights.takeEvents(eventAt(event), EPOCH);
      this.beams.takeEvents(eventAt(event), EPOCH);
    }
  }

  /** The lights at `time`. */
  at(time: number, sight = FULL_SIGHT): Float32Array[] {
    this.beams.build(time, sight);
    this.lights.build(time, this.shots, this.beams, sight);
    return Array.from({ length: this.lights.count }, (_, i) =>
      this.lights.data.slice(i * LIGHT_FLOATS, (i + 1) * LIGHT_FLOATS),
    );
  }

  strengths(time: number, sight = FULL_SIGHT): number[] {
    return this.at(time, sight).map((light) => light[LightFloat.startStrength] as number);
  }
}

const EXPLOSION: Event = { type: EventType.Explosion, weapon: CANNON, kind: ShotKind.Cannon };
const BEAM: Event = { type: EventType.Beam, weapon: LASER, kind: ShotKind.Beam, end: 700 };

test("an explosion's light comes up, stays and fades to nothing", () => {
  const scene = new Scene(EXPLOSION);
  const [rising, full, fading] = [0.5, 2, 7].map((age) => scene.strengths(BORN + age)[0] as number);
  assert.equal(rising, 0.5);
  assert.equal(full, 1);
  assert.ok((fading as number) > 0 && (fading as number) < 1);
  assert.deepEqual(scene.at(BORN + 60), []);
});

test("no flash jumps from one tenth of a frame to the next", () => {
  const flash = { sustain: 3, life: 10 } as Flash;
  for (let age = 0; age < 10; age += 0.1)
    assert.ok(Math.abs(burning(flash, age + 0.1) - burning(flash, age)) < 0.15, `${age}`);
});

test("a calm flash changes by a small part of itself from frame to frame, and gives no more light", () => {
  const flash = { sustain: 1, life: 6 } as Flash;
  const ages = Array.from({ length: 16 }, (_, age) => age);
  const total = (strength: typeof burning) =>
    ages.reduce((sum, age) => sum + Math.max(strength(flash, age), 0), 0);
  for (const age of ages)
    assert.ok(Math.abs(calmBurning(flash, age + 1) - calmBurning(flash, age)) < 0.25, `${age}`);
  assert.equal(calmBurning(flash, 15), 0);
  assert.ok(total(calmBurning) < 1.1 * total(burning));
});

test("a shot's light moves with it and comes up over its first frames", () => {
  const scene = new Scene();
  scene.shots = shell();
  assert.deepEqual(scene.strengths(BORN + 1), [0.5]);
  assert.deepEqual(scene.strengths(BORN + 4), [1]);
  assert.equal(scene.at(BORN + 4)[0]?.[LightFloat.start], 540);
});

test("a beam is a line of light and a light where it hits", () => {
  const [line, hit] = new Scene(BEAM).at(BORN + 1) as [Float32Array, Float32Array];
  assert.deepEqual([line[LightFloat.start], line[LightFloat.end]], [500, 700]);
  assert.deepEqual([hit[LightFloat.start], hit[LightFloat.end]], [700, 700]);
});

test("the explosions of a beam's hits give no light of their own", () => {
  const hit = { type: EventType.Explosion, weapon: LASER, kind: ShotKind.Beam };
  assert.deepEqual(new Scene(hit).at(BORN + 1), []);
});

test("lightning is a line of light", () => {
  const bolt = { type: EventType.Beam, weapon: LIGHTNING, kind: ShotKind.Lightning, end: 600 };
  const [line] = new Scene(bolt).at(BORN + 1) as [Float32Array];
  assert.deepEqual([line[LightFloat.start], line[LightFloat.end]], [500, 600]);
});

test("a team is shown no light of what it does not see", () => {
  const scene = new Scene(EXPLOSION, BEAM);
  scene.shots = shell();
  assert.ok(scene.at(BORN + 1).length > 0);
  assert.deepEqual(scene.at(BORN + 1, BLIND), []);
});

test("a team is shown the light of its own explosions", () => {
  const own: ShownSight = { ...BLIND, owns: (team) => team === TEAM };
  assert.equal(new Scene(EXPLOSION).at(BORN + 1, own).length, 1);
});

test("a light high above the ground and one out of view are left out", () => {
  assert.deepEqual(new Scene({ ...EXPLOSION, y: 900 }).at(BORN + 1), []);
  assert.deepEqual(new Scene({ ...EXPLOSION, x: 9000 }).at(BORN + 1), []);
});

test("a light smaller than the map's texels is as large as they are, and dimmer", () => {
  const scene = new Scene(EXPLOSION);
  const near = scene.at(BORN + 2)[0] as Float32Array;
  const view = wideView();
  view.texel = 200;
  Object.assign(scene.lights, { view });
  const far = scene.at(BORN + 2)[0] as Float32Array;
  assert.ok((far[LightFloat.radius] as number) > (near[LightFloat.radius] as number));
  assert.ok((far[LightFloat.startStrength] as number) < 0.5);
});

test("a nuclear flash burns on while more explosions than are kept come and go", () => {
  const scene = new Scene({ type: EventType.Explosion, weapon: NUKE, kind: ShotKind.Starburst });
  const before = scene.strengths(BORN + 100);
  for (let i = 0; i < FLASH_CAPACITY; i++)
    scene.lights.takeEvents(eventAt(EXPLOSION, BORN + Math.floor(i / 25)), EPOCH);
  assert.deepEqual(scene.strengths(BORN + 100), before);
});

test("with more flashes burning than are kept, the latest ones are", () => {
  const scene = new Scene();
  for (let i = 0; i < FLASH_CAPACITY; i++) scene.lights.takeEvents(eventAt(EXPLOSION), EPOCH);
  scene.lights.takeEvents(eventAt({ ...EXPLOSION, x: 700 }), EPOCH);
  const places = scene.at(BORN + 1).map((light) => light[LightFloat.start]);
  assert.equal(places.filter((x) => x === 700).length, 1);
});

test("after a jump in time the flashes are gone", () => {
  const scene = new Scene(EXPLOSION);
  scene.lights.restart();
  assert.deepEqual(scene.at(BORN + 1), []);
});
