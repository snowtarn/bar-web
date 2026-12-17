import assert from "node:assert/strict";
import { test } from "node:test";
import { READ_PHASES, ReadProfile } from "./read-profile.ts";

test("sums each phase's time per frame read, in order", () => {
  const profile = new ReadProfile();
  for (let frame = 0; frame < 2; frame++) {
    profile.begin();
    for (const _ of READ_PHASES) profile.mark();
  }
  profile.uploadBytes = 300;
  const summary = profile.summary();
  assert.equal(summary.frames, 2);
  assert.deepEqual(Object.keys(summary.msPerFrame), [...READ_PHASES]);
  assert.ok(Object.values(summary.msPerFrame).every((ms) => ms >= 0));
  assert.equal(summary.uploadBytesPerFrame, 150);
});

test("reset forgets the frames", () => {
  const profile = new ReadProfile();
  profile.begin();
  profile.mark();
  profile.reset();
  assert.equal(profile.summary().frames, 0);
});
