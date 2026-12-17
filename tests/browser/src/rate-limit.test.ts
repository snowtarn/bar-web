import assert from "node:assert/strict";
import { test } from "node:test";
import { RateLimit } from "./rate-limit.ts";

function limited(max: number, windowMs = 1000, maxKeys?: number) {
  const clock = { time: 0 };
  const limit = new RateLimit({ max, windowMs, maxKeys, now: () => clock.time });
  return { limit, clock };
}

test("posts up to the maximum are allowed, the next is not", () => {
  const { limit } = limited(2);
  assert.equal(limit.check("a").allowed, true);
  assert.equal(limit.check("a").allowed, true);
  assert.equal(limit.check("a").allowed, false);
});

test("the refusal says how long until the window ends", () => {
  const { limit, clock } = limited(1, 1000);
  limit.check("a");
  clock.time = 300;
  assert.deepEqual(limit.check("a"), { allowed: false, retryAfterMs: 700 });
});

test("a new window starts after the old one ends", () => {
  const { limit, clock } = limited(1, 1000);
  limit.check("a");
  clock.time = 1000;
  assert.equal(limit.check("a").allowed, true);
});

test("keys are counted apart", () => {
  const { limit } = limited(1);
  limit.check("a");
  assert.equal(limit.check("b").allowed, true);
});

test("a full table of live keys refuses a new key, and takes it once one has expired", () => {
  const { limit, clock } = limited(1, 1000, 2);
  limit.check("a");
  limit.check("b");
  assert.equal(limit.check("c").allowed, false);
  clock.time = 1000;
  assert.equal(limit.check("c").allowed, true);
});
