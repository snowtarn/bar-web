import assert from "node:assert/strict";
import { test } from "node:test";
import { Flags } from "../reader/layout.ts";
import { FADE_FRAMES, UnitStates } from "./unit-states.ts";

const cloaked = (id: number) => ({ id, paralysis: 0, cloaked: true });
const paralysed = (id: number, paralysis: number) => ({ id, paralysis, cloaked: false });

test("a unit is paralysed as long as the reports name it", () => {
  const states = new UnitStates();
  states.set([paralysed(3, 1.2)]);
  assert.deepEqual([states.paralysisOf(3), states.paralysisOf(4)], [1.2, 0]);
  states.set([]);
  assert.equal(states.paralysisOf(3), 0);
});

test("a unit that cloaks while watched turns over the fade, and back", () => {
  const states = new UnitStates();
  states.set([]);
  states.advance(100);
  states.set([cloaked(3)]);
  states.advance(100 + FADE_FRAMES / 3);
  assert.ok(Math.abs(states.cloakOf(3) - 1 / 3) < 1e-6);
  states.advance(200);
  assert.equal(states.cloakOf(3), 1);
  states.set([]);
  assert.equal(states.cloakOf(3), 1);
  states.advance(200 + FADE_FRAMES);
  assert.equal(states.cloakOf(3), 0);
});

test("a unit cloaked before the first report, or before a jump, is cloaked at once", () => {
  const states = new UnitStates();
  states.set([cloaked(3)]);
  assert.equal(states.cloakOf(3), 1);
  states.restart();
  assert.equal(states.cloakOf(3), 0);
  states.set([cloaked(3)]);
  assert.equal(states.cloakOf(3), 1);
});

test("a paused game keeps a turning unit as it is", () => {
  const states = new UnitStates();
  states.set([]);
  states.advance(100);
  states.set([cloaked(3)]);
  states.advance(105);
  const level = states.cloakOf(3);
  states.advance(105);
  assert.equal(states.cloakOf(3), level);
});

const UNIT = 3;

/** Reads a frame in which unit 3 has these flags. */
const readFlags = (states: UnitStates, flags: number) =>
  states.read({ count: 1, ids: [UNIT], flags: { length: UNIT + 1, [UNIT]: flags } });

test("a unit whose record says stunned is just stunned, unless the page knows it is more", () => {
  const states = new UnitStates();
  readFlags(states, Flags.Stunned);
  assert.equal(states.paralysisOf(UNIT), 1);
  states.set([paralysed(UNIT, 1.4)]);
  assert.equal(states.paralysisOf(UNIT), 1.4);
  states.set([]);
  readFlags(states, 0);
  assert.equal(states.paralysisOf(UNIT), 0);
});

test("a unit whose record says cloaked turns over the fade, and is so at once after a jump", () => {
  const states = new UnitStates();
  readFlags(states, 0);
  states.advance(100);
  readFlags(states, Flags.Cloaked);
  assert.equal(states.cloakOf(UNIT), 0);
  states.advance(100 + FADE_FRAMES / 3);
  assert.ok(Math.abs(states.cloakOf(UNIT) - 1 / 3) < 1e-6);
  states.restart();
  readFlags(states, Flags.Cloaked);
  assert.equal(states.cloakOf(UNIT), 1);
});

test("records without the states leave the page's first report at once", () => {
  const states = new UnitStates();
  readFlags(states, 0);
  states.set([cloaked(UNIT)]);
  readFlags(states, 0);
  states.advance(100);
  assert.equal(states.cloakOf(UNIT), 1);
});
