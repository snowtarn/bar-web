import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderInterface as RI } from "../../../renderer/ts/scene/dist/index.js";
import { EpochGate, freshPlays, MAX_AGE_FRAMES, soundEvents } from "./sound-events.mjs";
import { eventCopy } from "./tests/testing.mjs";

test("only Sound events of the epoch drawn become plays", () => {
  const copy = eventCopy([
    { sound: 3, epoch: 2 },
    { type: RI.EventType.Explosion, epoch: 2 },
    { sound: 4, epoch: 1 },
  ]);
  assert.deepEqual(
    soundEvents(copy, 2).map((p) => p.sound),
    [3],
  );
});

test("a play carries its frame, channel, place, volume and flags", () => {
  const flags = RI.SoundEventFlags.Positioned | RI.SoundEventFlags.InView;
  const [p] = soundEvents(
    eventCopy([
      { frame: 90, channel: 2, sound: 7, position: [1, 2, 3], volume: 2.5, unit: 4, flags },
    ]),
    1,
  );
  assert.deepEqual(p, {
    frame: 90,
    sound: 7,
    channel: 2,
    volume: 2.5,
    positioned: true,
    inView: true,
    position: [1, 2, 3],
    unit: 4,
  });
});

test("plays older than half a second behind the newest are not heard (a seek's past)", () => {
  const plays = [{ frame: 100 }, { frame: 100 - MAX_AGE_FRAMES }, { frame: 99 - MAX_AGE_FRAMES }];
  assert.deepEqual(
    freshPlays(plays).map((p) => p.frame),
    [100, 100 - MAX_AGE_FRAMES],
  );
});

test("the first read of each epoch (a seek's state frame) is not heard, later ones are", () => {
  const gate = new EpochGate();
  assert.deepEqual(
    [1, 1, 1, 2, 2].map((epoch) => gate.accept(epoch)),
    [false, true, true, false, true],
  );
});
