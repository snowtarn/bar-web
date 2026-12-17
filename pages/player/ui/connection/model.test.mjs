import assert from "node:assert/strict";
import { test } from "node:test";
import { detailRows, healthy, heldSegments, lowerSpeed, markText } from "./model.mjs";

// A playback buffer status: playing at 1× on a good link, with `over` changed.
const status = (over = {}) => ({
  state: "playing",
  holding: false,
  speed: 1,
  paused: false,
  visible: true,
  aheadSeconds: 40,
  ranges: [[0, 1199]],
  throughputMbit: 5,
  latencyMs: 160,
  needMbit: 0.8,
  heaviest: { frame: 2400, mbit: 2 },
  sustainableSpeed: 4,
  waitSeconds: null,
  inFlight: 1,
  bytesDownloaded: 3e6,
  bytesHeld: 1.5e6,
  budgetBytes: 16e6,
  rebuffers: 0,
  retries: 0,
  lastError: null,
  ...over,
});

test("playing on a good link says nothing", () => {
  assert.equal(healthy(status()), true);
  assert.equal(markText(status()), null);
  assert.equal(markText(null), null);
});

test("held playback says it is buffering, with the wait when known", () => {
  assert.equal(
    markText(status({ state: "buffering", holding: true, waitSeconds: 6 })),
    "buffering, 6 s",
  );
  assert.equal(markText(status({ state: "starting", holding: true })), "buffering");
});

test("a link too slow for the speed says so with both rates", () => {
  const s = status({ state: "too-slow", speed: 2, throughputMbit: 1.1, needMbit: 1.94 });
  assert.equal(markText(s), "connection too slow for 2×: 1.1 of 1.9 Mbit/s");
});

test("retrying and offline are said plainly", () => {
  assert.equal(markText(status({ state: "offline" })), "offline, retrying");
  assert.equal(markText(status({ state: "retrying" })), "connection lost, retrying");
});

test("a lower speed is offered only when the link cannot keep up", () => {
  assert.equal(lowerSpeed(status()), null);
  assert.equal(lowerSpeed(status({ state: "too-slow", speed: 2, sustainableSpeed: 1 })), 1);
  assert.equal(
    lowerSpeed(status({ state: "starting", holding: true, speed: 2, sustainableSpeed: 1 })),
    null,
  );
  assert.equal(
    lowerSpeed(status({ state: "buffering", holding: true, speed: 4, sustainableSpeed: 2 })),
    2,
  );
});

test("held ranges become parts of the line", () => {
  assert.deepEqual(
    heldSegments(
      [
        [0, 99],
        [300, 399],
      ],
      0,
      400,
    ),
    [
      { left: 0, width: 25 },
      { left: 75, width: 25 },
    ],
  );
});

test("the view lists the numbers", () => {
  const rows = Object.fromEntries(detailRows(status()));
  assert.equal(rows["Link, measured"], "5.0 Mbit/s");
  assert.equal(rows["Held ahead"], "40 s · 1.5 of 16.0 MB");
  assert.equal(rows["Heaviest ahead"], "2.0 Mbit/s at 1× (1:20)");
});
