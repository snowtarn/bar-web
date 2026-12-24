import assert from "node:assert/strict";
import { test } from "node:test";
import { FeatureEventFlags, ShotKind } from "../reader/layout.ts";
import type { FeatureDefInfo, UnitDefInfo, WeaponDefInfo } from "../reader/records.ts";
import { bytesPerCall } from "../testing/alloc-meter.ts";
import { EPOCH, Read, WEAPONS } from "../testing/felled-tree.ts";
import { alive, everywhere, nowhere, ofKind, play } from "../testing/fire-particles.ts";
import { FireKind } from "./fire-particles.ts";
import { Fires } from "./fires.ts";
import { flamesAt, type Sight, smokeAt, WreckFires, wreckFireLook } from "./wreck-fires.ts";

const { Created, Removed } = FeatureEventFlags;
const AT = [300, 10, 400] as const;
const DIED = 100;
/** Bytes an update may allocate, whatever burns. */
const BUDGET = 200;

const TANK = unitDef("tank", 42);
const Def = { rock: 0, wreck: 1, heap: 2 } as const;
const FEATURES = ["rock", "tank_dead", "tank_heap"].map((name) => ({ name }) as FeatureDefInfo);

function unitDef(name: string, radius: number): UnitDefInfo {
  const footprint = { footprintX: 32, footprintZ: 32 };
  return { name, radius, present: true, building: false, ...footprint } as UnitDefInfo;
}

function wrecksAfter(read: Read): Fires {
  const wrecks = new WreckFires();
  wrecks.setDefs(FEATURES, [TANK], WEAPONS);
  wrecks.read(read.events, EPOCH, everywhere);
  return new Fires([wrecks]);
}

const made = (def: number, at: readonly number[] = AT): Read =>
  new Read().feature(DIED, 5, Created, def, at);

/** How many particles are alive 20 frames after DIED. */
function burning(read: Read): number {
  const fires = wrecksAfter(read);
  play(fires, DIED, DIED + 20);
  return alive(fires, DIED + 20).length;
}

test("a new wreck burns and smokes where it lies, without embers", () => {
  const fires = wrecksAfter(made(Def.wreck));
  play(fires, DIED - 10, DIED + 20);
  const particles = alive(fires, DIED + 20);
  assert.ok(ofKind(particles, FireKind.flame).length > 3);
  assert.ok(ofKind(particles, FireKind.smoke).length > 3);
  assert.equal(ofKind(particles, FireKind.ember).length, 0);
  assert.ok(particles.every((p) => p.born >= DIED && Math.abs(p.x - AT[0]) < 15));
});

test("a heap burns if a unit left it, not if a wreck did", () => {
  assert.ok(burning(made(Def.heap)) > 0);
  assert.equal(burning(made(Def.heap).feature(DIED, 4, Removed, Def.wreck, AT)), 0);
});

test("other features, wrecks under water and those announced after a seek do not burn", () => {
  assert.equal(burning(made(Def.rock)), 0);
  assert.equal(burning(made(Def.wreck, [300, -20, 400])), 0);
  assert.equal(burning(made(Def.wreck, [0, 0, 0])), 0);
});

test("the flames go in 3.6 seconds, the smoke thins until 11, then nothing is drawn", () => {
  const look = wreckFireLook(TANK, false);
  assert.deepEqual([look.shrinks, look.burns, look.smokes], [36, 108, 326]);
  assert.deepEqual([flamesAt(look, 36), flamesAt(look, 72), flamesAt(look, 108)], [1, 0.5, 0]);
  assert.equal(smokeAt(look, 60), 1);
  assert.equal(smokeAt(look, 326).toFixed(2), "0.20");
  const fires = wrecksAfter(made(Def.wreck));
  play(fires, DIED, DIED + 700);
  assert.equal(fires.drawn, 0);
});

test("a large unit's wreck burns in several places, a small one's briefly in one", () => {
  const large = wreckFireLook(unitDef("large", 90), false);
  const small = wreckFireLook(unitDef("small", 10), false);
  assert.ok(large.places >= 3 && large.spread > 10);
  assert.equal(small.places, 0);
  assert.ok(small.burns < large.burns);
});

test("a flamethrower's wreck burns larger and longer", () => {
  const flame = { name: "tank_flame", present: true, kind: ShotKind.Flame } as WeaponDefInfo;
  const count = (weapons: WeaponDefInfo[]): number => {
    const wrecks = new WreckFires();
    wrecks.setDefs(FEATURES, [TANK], weapons);
    wrecks.read(made(Def.wreck).events, EPOCH, everywhere);
    const fires = new Fires([wrecks]);
    play(fires, DIED, DIED + 30);
    return alive(fires, DIED + 30).length;
  };
  assert.ok(count([flame]) > count([]) * 1.5);
});

test("after a restart the wreck's fire is as old as it is", () => {
  const fires = wrecksAfter(made(Def.wreck));
  play(fires, DIED, DIED + 60);
  const played = alive(fires, DIED + 60);
  fires.restart();
  fires.update(DIED + 60);
  assert.deepEqual(alive(fires, DIED + 60), played);
});

test("laying a battle's wrecks allocates nothing per particle", () => {
  const read = new Read();
  for (let i = 0; i < 30; i++) read.feature(DIED, i, Created, Def.wreck, [300 + i, 10, 400]);
  const fires = wrecksAfter(read);
  let time = DIED;
  const bytes = bytesPerCall(
    () => {
      time += 0.5;
      if (time > DIED + 400) {
        fires.restart();
        time = DIED;
      }
      fires.update(time);
    },
    50_000,
    BUDGET,
  );
  assert.ok(bytes < BUDGET, `${bytes} bytes per update`);
});

/** The fire of a wreck made where the shown team has `sight`, played for 20 frames. */
function seenWith(sight: Sight): { wrecks: WreckFires; fires: Fires } {
  const wrecks = new WreckFires();
  wrecks.setDefs(FEATURES, [TANK], WEAPONS);
  wrecks.read(made(Def.wreck).events, EPOCH, sight);
  const fires = new Fires([wrecks]);
  play(fires, DIED, DIED + 20);
  return { wrecks, fires };
}

test("the wreck of a unit that died out of sight does not burn", () => {
  assert.equal(alive(seenWith(nowhere).fires, DIED + 20).length, 0);
});

test("one that died in sight burns on once sight is lost, as in BAR", () => {
  const { fires } = seenWith(everywhere);
  assert.ok(alive(fires, DIED + 20, nowhere).length > 0);
});

test("with another view shown, a wreck burns if that sees it", () => {
  const { wrecks, fires } = seenWith(nowhere);
  const looked = (sight: Sight): number => {
    wrecks.lookAgain(sight);
    fires.restart();
    fires.update(DIED + 20);
    return alive(fires, DIED + 20).length;
  };
  assert.ok(looked(everywhere) > 0);
  assert.equal(looked(nowhere), 0);
});
