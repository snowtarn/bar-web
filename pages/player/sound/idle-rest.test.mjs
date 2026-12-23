import assert from "node:assert/strict";
import { test } from "node:test";
import { IdleRest } from "./idle-rest.mjs";

// A paused game without sound or music; `rests` is what the audio was last told.
function pausedGame() {
  const game = { paused: true, playing: false, voices: 0, rests: false };
  const audio = {
    engine: {
      limiter: {
        get count() {
          return game.voices;
        },
      },
    },
    rest: (on) => {
      game.rests = on;
    },
  };
  const music = {
    get playing() {
      return game.playing;
    },
  };
  game.rule = new IdleRest({ audio, music, paused: () => game.paused });
  return game;
}

function resting() {
  const game = pausedGame();
  game.rule.frame(1000);
  assert.equal(game.rests, true);
  return game;
}

test("the audio rests after a second of a silent pause", () => {
  const game = pausedGame();
  game.rule.frame(999);
  assert.equal(game.rests, false);
  game.rule.frame(1);
  assert.equal(game.rests, true);
});

for (const [what, change] of [
  ["the game goes on", { paused: false }],
  ["a sound plays", { voices: 1 }],
  ["music plays", { playing: true }],
])
  test(`the rest ends once ${what}`, () => {
    const game = Object.assign(resting(), change);
    game.rule.frame(16);
    assert.equal(game.rests, false);
  });
