// The page's whole sound path (mount, the start by a gesture, the events of the
// frames read, the bank, the engine) with a stand-in AudioContext: a Sound event
// in view must start a source. A page can be silent while every count looks
// fine; this is the test that fails then.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { RenderInterface as RI, Seen } from "../../../renderer/ts/scene/dist/index.js";
import { mountSound } from "./mount-sound.mjs";
import { eventCopy, fakeContext, item } from "./tests/testing.mjs";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const tick = () => new Promise((r) => setTimeout(r, 0));

let drawFrame; // the page's frame callback, given the time

// What the page's globals are in a browser, as far as the mount uses them.
beforeEach(() => {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.requestAnimationFrame = (tick) => {
    drawFrame = tick;
  };
});
afterEach(() => {
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
  delete globalThis.requestAnimationFrame;
});

function fakeViewer() {
  return {
    units: { team: () => 1 },
    sight: { seen: () => Seen.Visible },
    camera: { eye: [0, 300, 0], target: [0, 0, 0], distance: 300 },
    viewProjection: IDENTITY,
    playback: { paused: false, speedFactor: 1 },
    weaponDefs: [],
    soundItems: () => [null, item()],
    onEvents: null,
  };
}

// The sound mounted and started as a tap starts it; `context` records what is started.
async function startedSound() {
  const viewer = fakeViewer();
  const context = fakeContext("suspended");
  const sound = mountSound(viewer, {
    read: async () => new Uint8Array(1),
    preload: ["sounds/boom.wav"],
    makeContext: () => context,
  });
  sound.setMuted(false);
  await tick();
  return { viewer, context, sound };
}

// A frame read with one Sound event at the camera's target, in epoch 1.
const read = (viewer, frame, epoch = 1) =>
  viewer.onEvents(eventCopy([{ frame, epoch, position: [0, 0, 0] }]), epoch);

test("a Sound event of a frame read starts a source once its sound is decoded", async () => {
  const { viewer, context, sound } = await startedSound();
  assert.equal(sound.silent, false);
  read(viewer, 10); // the epoch's first read (a seek's state frame) is not heard
  await tick();
  read(viewer, 11);
  assert.equal(context.started.length, 1, "no source started for a Sound event in view");
  assert.equal(sound.problem, null);
});

test("a seek stops the sounds of the moment it leaves", async () => {
  const { viewer, context, sound } = await startedSound();
  read(viewer, 10);
  await tick();
  read(viewer, 11);
  read(viewer, 500, 2); // the seek's state frame
  assert.equal(context.started[0].stopped, true);
  assert.equal(sound.stats().voices, 0);
});

test("while muted, a Sound event starts nothing and no audio is made", async () => {
  const viewer = fakeViewer();
  let made = 0;
  const sound = mountSound(viewer, {
    read: async () => new Uint8Array(1),
    makeContext: () => {
      made++;
      return fakeContext("suspended");
    },
  });
  sound.setMuted(true);
  await tick();
  read(viewer, 10);
  read(viewer, 11);
  assert.equal(made, 0);
});

test("with the sound effects switched off, no Sound event is played", async () => {
  const { viewer, context, sound } = await startedSound();
  sound.setOn("effectsOn", false);
  await tick();
  read(viewer, 10);
  await tick();
  read(viewer, 11);
  assert.equal(context.started.length, 0);
  assert.equal(sound.problem, null, "effects off is not a sound problem");
});

test("a unit's own sound is played while the shown team sees the unit", async () => {
  const { viewer, context } = await startedSound();
  const flags = RI.SoundEventFlags.Positioned | RI.SoundEventFlags.InView;
  const unitSound = (frame) => viewer.onEvents(eventCopy([{ frame, epoch: 1, unit: 3, flags }]), 1);
  read(viewer, 10);
  await tick();
  viewer.sight.seen = () => Seen.Hidden;
  unitSound(11);
  assert.equal(context.started.length, 0);
  viewer.sight.seen = () => Seen.Visible;
  unitSound(12);
  assert.equal(context.started.length, 1);
});

test("paused without music the audio rests, and a sound still plays at once", async () => {
  const { viewer, context, sound } = await startedSound();
  sound.setOn("musicOn", false);
  read(viewer, 10);
  await tick();
  viewer.playback.paused = true;
  const now = performance.now();
  drawFrame(now + 2000);
  assert.equal(context.state, "suspended");
  assert.deepEqual([sound.silent, sound.problem], [false, null]);
  read(viewer, 11); // such as the answer to an order given in the pause
  drawFrame(now + 2016);
  assert.equal(context.started.length, 1);
  assert.equal(context.state, "running");
});

test("a large fight in view turns the battle down", async () => {
  const { viewer, context } = await startedSound();
  viewer.weaponDefs = [{ present: true, damage: 100 }];
  const explosions = Array(500).fill({ type: RI.EventType.Explosion, sound: 0 });
  read(viewer, 10);
  viewer.onEvents(eventCopy(explosions), 1);
  drawFrame(performance.now());
  const levels = context.gains.map((g) => g.gain.value);
  assert.ok(levels.some((level) => Math.abs(level - 0.9995 ** 500) < 0.01));
});
