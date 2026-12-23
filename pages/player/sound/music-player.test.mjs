import assert from "node:assert/strict";
import { test } from "node:test";
import { MusicPlayer } from "./music-player.mjs";

const TRACK = "music/original/peace/Ryan Krause - Sanctum.ogg";

function fakeElement() {
  const element = {
    src: "",
    paused: true,
    currentTime: 0,
    duration: Number.NaN,
    plays: 0,
    removeAttribute: () => {
      element.src = "";
    },
    pause: () => {
      element.paused = true;
    },
    play: async () => {
      element.paused = false;
      element.plays++;
    },
  };
  return element;
}

function fakeContext() {
  const node = () => ({ connect: () => {}, gain: { value: 1 } });
  return { createGain: node, createMediaElementSource: node, destination: {} };
}

// A player with a fake page audio; `bytes(file)` answers the reads.
function setup({ bytes = () => new Uint8Array(4), master = 0.5 } = {}) {
  const audio = { audible: true, context: fakeContext(), output: {} };
  const music = { on: true };
  const sent = [];
  const reads = [];
  const elements = [];
  const player = new MusicPlayer({
    audio,
    read: async (file) => {
      reads.push(file);
      return bytes(file);
    },
    volume: () => master,
    enabled: () => music.on,
    send: (line) => sent.push(line),
    makeElement: () => elements[elements.push(fakeElement()) - 1],
  });
  return { player, audio, music, sent, reads, elements };
}

const stream = (values = {}) => ({ serial: 1, file: TRACK, volume: 0.5, paused: false, ...values });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

URL.createObjectURL = () => "blob:track";
URL.revokeObjectURL = () => {};

test("a stream is read from the game's files and played at the master volume times its own", async () => {
  const { player, reads, elements } = setup();
  player.set(stream());
  await settle();
  assert.deepEqual(reads, [TRACK]);
  assert.equal(elements[0].src, "blob:track");
  assert.equal(elements[0].paused, false);
  assert.equal(player.graph.gain.gain.value, 0.25);
  player.unload();
});

test("nothing is read or played before the browser lets the sound start", async () => {
  const { player, audio, reads, elements } = setup();
  audio.audible = false;
  player.set(stream());
  await settle();
  assert.deepEqual(reads, []);
  assert.equal(elements.length, 0);
  audio.audible = true;
  player.sync();
  await settle();
  assert.deepEqual(reads, [TRACK]);
  player.unload();
});

test("muting holds the track where it is, and unmuting goes on", async () => {
  const { player, audio, elements } = setup();
  player.set(stream());
  await settle();
  audio.audible = false;
  player.sync();
  assert.equal(elements[0].paused, true);
  audio.audible = true;
  player.sync();
  assert.equal(elements[0].paused, false);
  assert.equal(elements[0].src, "blob:track");
  player.unload();
});

test("the widget's pause and volume follow", async () => {
  const { player, elements } = setup();
  player.set(stream());
  await settle();
  player.set(stream({ paused: true, volume: 0.1 }));
  assert.equal(elements[0].paused, true);
  assert.equal(player.graph.gain.gain.value, 0.05);
  player.set(stream({ paused: false }));
  assert.equal(elements[0].paused, false);
  player.unload();
});

test("a new stream replaces the track; an empty one stops it", async () => {
  const { player, reads, elements } = setup();
  player.set(stream());
  await settle();
  player.set(stream({ serial: 2, file: "music/original/warhigh/a.ogg" }));
  await settle();
  assert.deepEqual(reads, [TRACK, "music/original/warhigh/a.ogg"]);
  assert.equal(elements.length, 1);
  player.set(stream({ serial: 3, file: "" }));
  assert.equal(elements[0].paused, true);
  assert.equal(elements[0].src, "");
  assert.equal(player.timer, null);
});

test("a track that was replaced before it was read is not played", async () => {
  const { player, elements } = setup();
  player.set(stream());
  player.set(stream({ serial: 2, file: "" }));
  await settle();
  assert.equal(elements[0].src, "");
  assert.equal(elements[0].plays, 0);
});

test("LuaUI hears how far the track is, once the browser knows its length", async () => {
  const { player, sent, elements } = setup();
  player.set(stream());
  await settle();
  player.report();
  assert.deepEqual(sent, []);
  elements[0].duration = 200;
  elements[0].currentTime = 12.345;
  player.report();
  assert.deepEqual(sent, ["music 1 12.35 200.00"]);
  player.unload();
});

test("the end of a track tells LuaUI there is none, once", async () => {
  const { player, sent, elements } = setup();
  player.set(stream());
  await settle();
  elements[0].onended();
  elements[0].onended();
  assert.deepEqual(sent, ["music 1 0 0"]);
  player.sync(); // the same stream is not started again
  assert.equal(elements[0].src, "");
});

async function quietly(run) {
  const warn = console.warn;
  console.warn = () => {};
  await run();
  await settle();
  console.warn = warn;
}

// A player whose track was paused, in a browser with this play().
async function pausedWith(play) {
  const made = setup();
  made.player.set(stream());
  await settle();
  made.player.set(stream({ paused: true }));
  made.elements[0].play = play;
  return made;
}

test("a play() that returns no promise goes on playing", async () => {
  const { player, sent } = await pausedWith(() => undefined);
  await quietly(() => player.set(stream()));
  assert.deepEqual(sent, []);
  assert.equal(player.stats.failed, 0);
  player.unload();
});

test("a play() that throws is a stream that ended", async () => {
  const { player, sent } = await pausedWith(() => {
    throw new Error("not allowed");
  });
  await quietly(() => player.set(stream()));
  assert.deepEqual(sent, ["music 1 0 0"]);
  assert.equal(player.stats.failed, 1);
});

test("a track the game does not have is a stream that ended", async () => {
  const { player, sent } = setup({ bytes: () => null });
  await quietly(() => player.set(stream()));
  assert.deepEqual(sent, ["music 1 0 0"]);
  assert.equal(player.stats.failed, 1);
});

test("with the music switched off nothing is read; switched on, the track plays", async () => {
  const { player, music, reads, elements } = setup();
  music.on = false;
  player.set(stream());
  await settle();
  assert.deepEqual(reads, []);
  music.on = true;
  player.sync();
  await settle();
  assert.equal(elements[0].paused, false);
  player.unload();
});

test("a track read while the music may not play waits, and plays once it may", async () => {
  const { player, music, elements } = setup();
  player.set(stream());
  music.on = false; // such as a phone's page left while the track is on its way
  await settle();
  assert.deepEqual([elements[0].src, elements[0].plays], ["blob:track", 0]);
  music.on = true;
  player.sync();
  assert.equal(elements[0].paused, false);
  player.unload();
});

test("a play() cut short by a pause is no failure", async () => {
  const { player, sent } = await pausedWith(async () => {
    throw new DOMException("interrupted by pause()", "AbortError");
  });
  await quietly(() => player.set(stream()));
  assert.deepEqual(sent, []);
  assert.equal(player.playing, true);
  player.unload();
});
