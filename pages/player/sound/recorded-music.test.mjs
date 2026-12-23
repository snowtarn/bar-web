import assert from "node:assert/strict";
import { test } from "node:test";
import { MusicDirector } from "./music-director.mjs";
import { RecordedMusic } from "./recorded-music.mjs";
import { LEVELS } from "./war-meter.mjs";

const TRACKS = {
  peace: ["peace.ogg"],
  warlow: ["low.ogg"],
  warhigh: ["high.ogg"],
  interludes: [],
  gameover: ["over.ogg"],
  victory: [],
  defeat: [],
};

// Recorded music over a game whose meter, end and start the test sets; `streams`: what the
// player was asked to play.
function setup({ begun = false, volume } = {}) {
  const game = { meter: 0, ended: false, begun };
  const streams = [];
  const music = new RecordedMusic({
    player: { set: (stream) => streams.push(stream) },
    director: new MusicDirector(TRACKS, { random: () => 0 }), // a track may give way after 20 s
    meterAt: () => game.meter,
    ended: () => game.ended,
    begun: () => game.begun,
    volume,
  });
  const last = () => streams.at(-1);
  const play = (played, total = 200) => music.heard(`music ${last().serial} ${played} ${total}`);
  return { game, music, last, play };
}

test("the music plays at BAR's music volume", () => {
  const { music, last } = setup({ volume: () => 0.5 });
  music.tick(0.1);
  assert.equal(last().volume, 0.5);
});

test("before the game begins, the first track starts at full volume", () => {
  const { music, last } = setup();
  music.tick(0.1);
  assert.deepEqual(last(), { serial: 1, file: "peace.ogg", volume: 1, paused: false });
});

test("a track started during the game fades in over about 10 seconds", () => {
  const { music, last } = setup({ begun: true });
  music.tick(0.1);
  assert.equal(last().volume, 0);
  music.tick(5);
  assert.equal(last().volume, 0.5);
  music.tick(6);
  assert.equal(last().volume, 1);
});

test("peace gives way to a battle once it has played 20 seconds: a quick fade, then war music", () => {
  const { game, music, last, play } = setup();
  music.tick(0.1);
  game.meter = LEVELS.high;
  play(10);
  music.tick(0.1);
  assert.equal(last().file, "peace.ogg", "not before 20 s");
  play(20);
  music.tick(0.1);
  music.tick(5);
  assert.equal(last().file, "high.ogg");
});

test("the end of the game fades to the game-over track, and then nothing plays", () => {
  const { game, music, last, play } = setup();
  music.tick(0.1);
  game.ended = true;
  music.tick(0.1);
  music.tick(3);
  assert.deepEqual(last(), { serial: 2, file: "over.ogg", volume: 1, paused: false });
  play(0, 0); // the game-over track ended
  music.tick(5);
  assert.equal(last().file, "");
});

test("a track that ended is followed by the next, 2 seconds after the last start at the soonest", () => {
  const { music, last, play } = setup();
  music.tick(0.1);
  play(0, 0);
  music.tick(0.1);
  assert.equal(last().serial, 1);
  music.tick(2);
  assert.equal(last().serial, 2);
  assert.equal(last().file, "peace.ogg");
});
