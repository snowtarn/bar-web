import assert from "node:assert/strict";
import { test } from "node:test";
import { fightAhead } from "./fights.mjs";

// A game of `seconds` one-second bins with fights: {second: damage}.
function game(seconds, fights) {
  const damage = new Array(seconds).fill(0);
  for (const [second, amount] of Object.entries(fights)) damage[second] = amount;
  return {
    frames: { first: 0, last: (seconds - 1) * 30, perSecond: 30 },
    binFrames: 30,
    damageTaken: [damage, []],
  };
}

const ahead = (stats, second) => {
  const frame = fightAhead(stats, second * 30);
  return frame === null ? null : frame / 30;
};

test("the next fight is the fiercest of the coming minutes, seen from a little before", () => {
  const stats = game(600, { 60: 100, 120: 500, 400: 9000 });
  // ten seconds of damage are counted, so the fight starts up to nine seconds before its peak
  assert.equal(ahead(stats, 0), 120 - 9 - 5);
});

test("an early raid counts although the last battle is far bigger", () => {
  const stats = game(1200, { 100: 5, 1100: 100_000 });
  assert.equal(ahead(stats, 0), 100 - 9 - 5);
});

test("asked again it goes on, also over quiet minutes, until no fight is left", () => {
  const stats = game(1200, { 100: 50, 1100: 80 });
  const first = ahead(stats, 0);
  const second = ahead(stats, first);
  assert.equal(second, 1100 - 9 - 5);
  assert.equal(ahead(stats, second), null);
});
