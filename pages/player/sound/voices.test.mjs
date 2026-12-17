import assert from "node:assert/strict";
import { test } from "node:test";
import { strongest, VoiceLimiter } from "./voices.mjs";

const voice = (sound, priority, loudness, endsAt = 10) => ({ sound, priority, loudness, endsAt });

function fullLimiter() {
  const limiter = new VoiceLimiter(2);
  limiter.add(voice(1, 0, 0.5));
  limiter.add(voice(2, 0, 0.1));
  return limiter;
}

test("a free voice is taken while an item is under its maxConcurrent", () => {
  const limiter = new VoiceLimiter(4);
  limiter.add(voice(1, 0, 1));
  assert.deepEqual(limiter.admit(voice(1, 0, 1), 2), { play: true, steal: null });
  limiter.add(voice(1, 0, 1));
  assert.equal(limiter.admit(voice(1, 0, 1), 2).play, false);
});

test("with every voice busy a stronger sound takes the weakest voice", () => {
  const limiter = fullLimiter();
  const { play, steal } = limiter.admit(voice(3, 0, 0.3), 16);
  assert.equal(play, true);
  assert.equal(steal.sound, 2);
});

test("a weaker sound is dropped; a higher priority wins over loudness", () => {
  const limiter = fullLimiter();
  assert.equal(limiter.admit(voice(3, 0, 0.05), 16).play, false);
  assert.equal(limiter.admit(voice(3, 1, 0.01), 16).play, true);
});

test("ended voices free their place", () => {
  const limiter = fullLimiter();
  limiter.expire(20);
  assert.equal(limiter.count, 0);
});

test("the strongest candidates start first", () => {
  const picked = strongest([voice(1, 0, 0.2), voice(2, 1, 0.1), voice(3, 0, 0.9)], 2);
  assert.deepEqual(
    picked.map((v) => v.sound),
    [2, 3],
  );
});

test("a lowered cap holds: a full limiter admits only by taking over the weakest", () => {
  const limiter = new VoiceLimiter(8);
  for (let i = 0; i < 8; i++) limiter.add(voice(i, 0, 0.5));
  limiter.maxVoices = 4;
  const { play, steal } = limiter.admit(voice(9, 0, 0.9), 16);
  assert.equal(play, true);
  assert.notEqual(steal, null);
  assert.equal(limiter.admit(voice(9, 0, 0.1), 16).play, false);
});
