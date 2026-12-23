import assert from "node:assert/strict";
import { test } from "node:test";
import { PageAudio } from "./page-audio.mjs";
import { fakeContext } from "./tests/testing.mjs";

const ON = { muted: false, master: 0.6, effects: 1 };
const MUTED = { ...ON, muted: true };

// A page's audio over a stand-in context that starts suspended, as before a gesture.
function pageAudio() {
  const reads = [];
  const contexts = [];
  const audio = new PageAudio({
    read: async (file) => {
      reads.push(file);
      return new Uint8Array(1);
    },
    preload: ["sounds/a.wav"],
    makeContext: () => {
      contexts.push(fakeContext("suspended"));
      return contexts.at(-1);
    },
  });
  return { audio, reads, contexts };
}

test("before the sound starts nothing is made and nothing is fetched", () => {
  const { audio, reads, contexts } = pageAudio();
  assert.equal(audio.audible, false);
  assert.equal(audio.state, "none");
  assert.deepEqual(reads, []);
  assert.equal(contexts.length, 0);
});

test("starting makes the audio once, runs it and fetches the preload set", async () => {
  const { audio, reads, contexts } = pageAudio();
  await audio.start(ON);
  await audio.start(ON);
  assert.equal(contexts.length, 1);
  assert.equal(audio.audible, true);
  assert.deepEqual(reads, ["sounds/a.wav"]);
});

test("muted, the audio is suspended and not audible; unmuted and started it plays again", async () => {
  const { audio } = pageAudio();
  await audio.start(ON);
  await audio.setVolumes(MUTED);
  assert.equal(audio.state, "suspended");
  assert.equal(audio.audible, false);
  await audio.setVolumes(ON);
  await audio.start(ON);
  assert.equal(audio.audible, true);
});

test("muting before the sound ever started makes nothing", async () => {
  const { audio, contexts } = pageAudio();
  await audio.setVolumes(MUTED);
  assert.equal(contexts.length, 0);
});

test("the voice cap follows its setting while the sound plays", async () => {
  let cap = 32;
  const audio = new PageAudio({
    read: async () => new Uint8Array(1),
    voices: () => cap,
    makeContext: () => fakeContext(),
  });
  await audio.start(ON);
  assert.equal(audio.engine.limiter.maxVoices, 32);
  cap = 16;
  audio.syncVoices();
  assert.equal(audio.engine.limiter.maxVoices, 16);
});

test("a new sample rate makes the context again at that rate and drops the decoded sounds", async () => {
  const rates = [];
  let rate = 44100;
  const { contexts } = pageAudio();
  const audio = new PageAudio({
    read: async () => new Uint8Array(1),
    sampleRate: () => rate,
    makeContext: (r) => {
      rates.push(r);
      contexts.push(fakeContext("suspended"));
      return contexts.at(-1);
    },
  });
  await audio.start(ON);
  rate = 24000;
  await audio.restart(ON);
  assert.deepEqual(rates, [44100, 24000]);
  assert.equal(contexts[0].state, "closed");
  assert.equal(audio.audible, true);
});

test("a new sample rate while muted leaves nothing running", async () => {
  const { audio, contexts } = pageAudio();
  await audio.start(ON);
  audio.muted = true;
  await audio.restart(MUTED);
  assert.equal(contexts.length, 1);
  assert.equal(audio.state, "none");
  assert.equal(audio.muted, true);
});

test("at rest the context is suspended, yet audible: what starts to play is heard", async () => {
  const { audio } = pageAudio();
  await audio.start(ON);
  audio.rest(true);
  assert.deepEqual([audio.state, audio.audible], ["suspended", true]);
  audio.rest(false);
  assert.equal(audio.state, "running");
});

test("muted, or before it started, the audio does not rest and is not woken", async () => {
  const { audio, contexts } = pageAudio();
  audio.rest(true);
  assert.equal(contexts.length, 0);
  await audio.start(ON);
  audio.rest(true);
  await audio.setVolumes(MUTED);
  audio.rest(false);
  assert.deepEqual([audio.state, audio.audible], ["suspended", false]);
});
