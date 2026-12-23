import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EQUAL_PER_FRAME,
  NEW_PER_FRAME,
  oneUnitInView,
  SILENT_SPEED,
  SoundEngine,
} from "./sound-engine.mjs";
import { buffer, fakeContext, item, play } from "./tests/testing.mjs";

// An engine with every sound decoded, the listener at the origin on the ground.
function engineOf(items = [null, item()], { maxVoices } = {}) {
  const context = fakeContext();
  const bank = { get: () => buffer(1) };
  const engine = new SoundEngine({ context, bank, maxVoices, random: () => 0.5 });
  engine.setItems(items);
  engine.setListener({ eye: [0, 100, 0], target: [0, 0, 100], distance: 400, height: 100 });
  return { engine, context };
}

test("a positioned sound plays through a panner at its place, with the engine's rolloff", () => {
  const { engine, context } = engineOf([null, item({ rolloff: 1.4 })]);
  engine.play([play({ position: [300, 0, 0] })]);
  assert.equal(context.started.length, 1);
  const [panner] = context.panners;
  assert.deepEqual(
    [panner.distanceModel, panner.refDistance, panner.rolloffFactor],
    ["inverse", 200, 7],
  );
  assert.equal(panner.positionX.value, 300);
});

test("muted or fast-forwarding: nothing plays", () => {
  const { engine, context } = engineOf();
  engine.play([play()], { speed: SILENT_SPEED });
  engine.setVolumes({ master: 1, effects: 1, muted: true });
  engine.play([play()]);
  assert.equal(context.started.length, 0);
});

test("a sound beyond its maxDist, or one for units in view that is not, is not played", () => {
  const { engine, context } = engineOf([null, item({ maxDist: 1000 })]);
  engine.play([play({ position: [5000, 0, 0] }), play({ inView: true })], { inView: () => false });
  assert.equal(context.started.length, 0);
  assert.deepEqual([engine.stats.tooFar, engine.stats.outOfView], [1, 1]);
});

const manySounds = (count) => Array.from({ length: count }, () => item());

test("per drawn frame only the loudest few start", () => {
  const { engine, context } = engineOf(manySounds(NEW_PER_FRAME + 4));
  const plays = Array.from({ length: NEW_PER_FRAME + 4 }, (_, i) =>
    play({ sound: i, position: [i * 500, 0, 0] }),
  );
  engine.play(plays);
  assert.equal(context.started.length, NEW_PER_FRAME);
  assert.equal(engine.stats.dropped, 4);
});

test("of one sound many times in a frame a few start, and leave places to the others", () => {
  const { engine, context } = engineOf([null, item(), item()]);
  const far = play({ sound: 2, position: [3000, 0, 0] });
  engine.play([...Array.from({ length: 20 }, () => play()), far]);
  assert.equal(context.started.length, EQUAL_PER_FRAME + 1);
  assert.equal(engine.stats.dropped, 20 - EQUAL_PER_FRAME);
});

test("a sound that plays as often as it may leaves its place to a weaker one", () => {
  const { engine, context } = engineOf([null, item({ maxConcurrent: 1 }), item()]);
  engine.play([play()]);
  engine.play([play(), play({ sound: 2, position: [3000, 0, 0] })]);
  assert.equal(context.started.length, 2);
});

test("a sound not decoded yet is skipped, not played late", () => {
  const { engine, context } = engineOf();
  engine.bank = { get: () => null };
  engine.play([play()]);
  assert.equal(context.started.length, 0);
  assert.equal(engine.stats.notLoaded, 1);
});

test("with every voice busy a louder sound takes the quietest voice", () => {
  const { engine, context } = engineOf(undefined, { maxVoices: 1 });
  engine.play([play({ position: [3000, 0, 0] })]);
  engine.play([play({ position: [10, 0, 0] })]);
  assert.equal(context.started.length, 2);
  assert.equal(context.started[0].stopped, true);
});

test("a voice cut off fades out before it stops, so it does not click", () => {
  const { engine, context } = engineOf();
  engine.play([play()]);
  const [voice] = engine.limiter.voices;
  engine.stop(voice);
  assert.equal(context.gains.at(-1).gain.value, 0);
  assert.ok(context.started[0].stoppedAt > context.currentTime);
  assert.equal(engine.limiter.count, 0);
});

test("of the unit replies in a frame only one unit's are heard; battle sounds all", () => {
  const c = (unit, inView) => ({ p: play({ unit, inView }) });
  const kept = oneUnitInView([c(1, false), c(5, true), c(5, true), c(6, true), c(2, false)]);
  assert.deepEqual(
    kept.map((k) => k.p.unit),
    [1, 5, 5, 2],
  );
});

test("the listener is written only when the camera moved", () => {
  const { engine, context } = engineOf();
  const camera = { eye: [0, 100, 0], target: [0, 0, 100], distance: 400, height: 100 };
  context.listener.positionX.value = 7; // a write would put the eye's x (0) back
  engine.setListener(camera);
  assert.equal(context.listener.positionX.value, 7);
  engine.setListener({ ...camera, eye: [5, 100, 0] });
  assert.equal(context.listener.positionX.value, 5);
});

test("zooming out lets the sounds already playing carry further, and turns the battle down", () => {
  const { engine, context } = engineOf();
  engine.play([play()]);
  engine.setListener({ eye: [0, 1200, 0], target: [0, 0, 0], distance: 5000, height: 1200 });
  assert.equal(context.panners[0].rolloffFactor, 2.5);
  assert.equal(engine.battleZoom.gain.value, 0.5);
});

test("each channel has its own volume, a factor of the effects volume", () => {
  const { engine } = engineOf();
  engine.setVolumes({ master: 1, effects: 0.8, muted: false, interface: 0.3, battle: 0.5 });
  const gain = (channel) => engine.channels.get(channel).gain.value;
  assert.deepEqual([gain(1), gain(2), gain(3), gain(4)], [0.5, 1, 1, 0.3]);
  assert.equal(engine.effects.gain.value, 0.8);
});
