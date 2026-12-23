import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderInterface as RI } from "../../../renderer/ts/scene/dist/index.js";
import { BattleLevel, LOWEST } from "./battle-level.mjs";
import { eventCopy } from "./tests/testing.mjs";

const GUN = 1;
const PARALYSER = 2;
const FOOTSTEP = 3;
const WEAPONS = [
  undefined,
  { present: true, damage: 50 },
  { present: true, damage: 50, paralyser: true },
  { present: true, damage: 0, harmless: true },
];

const explosion = (weapon, values) => ({
  type: RI.EventType.Explosion,
  sound: weapon, // the same half word
  ...values,
});

// The level after a read of `events` in epoch 1.
function levelAfter(events, inView = () => true) {
  const level = new BattleLevel();
  level.takeEvents(eventCopy(events), 1, WEAPONS, inView);
  return level.value;
}

test("each hit takes a little, a strong one more, as in BAR", () => {
  const level = new BattleLevel();
  level.hit(1000);
  assert.equal(level.value, 0.9995);
  level.reset();
  level.hit(20_000);
  assert.equal(level.value, 0.9995 ** 3);
});

test("a long fight goes no lower than BAR's 40 %", () => {
  const level = new BattleLevel();
  for (let i = 0; i < 10_000; i++) level.hit(100);
  assert.equal(level.value, LOWEST);
});

test("the volume comes back, however the time is cut into frames", () => {
  const [once, often] = [new BattleLevel(), new BattleLevel()];
  once.value = often.value = LOWEST;
  once.recover(10);
  for (let i = 0; i < 600; i++) often.recover(1 / 60);
  assert.ok(Math.abs(once.value - 0.779) < 0.001);
  assert.ok(Math.abs(once.value - often.value) < 1e-9);
});

test("an explosion of a weapon in view is a hit", () => {
  assert.equal(levelAfter([explosion(GUN)]), 0.9995);
  assert.equal(
    levelAfter([explosion(GUN, { position: [9, 0, 0] })], ([x]) => x < 5),
    1,
  );
});

test("debris, paralysers, harmless effects and another epoch are no hits", () => {
  const none = [
    explosion(RI.NO_WEAPON),
    explosion(PARALYSER),
    explosion(FOOTSTEP),
    explosion(GUN, { epoch: 2 }),
    { type: RI.EventType.WeaponFired, sound: GUN },
  ];
  assert.equal(levelAfter(none), 1);
});
