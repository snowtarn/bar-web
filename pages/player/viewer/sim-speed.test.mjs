import assert from "node:assert/strict";
import { test } from "node:test";
import { createSpeedMeter, playingText } from "./sim-speed.mjs";

test("the speed is the frames over the time of the recent samples", () => {
  const meter = createSpeedMeter(3000);
  meter.add(0, 0);
  meter.add(60, 1000);
  assert.equal(meter.fps(), 60);
  meter.add(300, 4000); // the first sample falls out of the window
  assert.equal(meter.fps(), 80);
});

test("no speed before two samples", () => {
  const meter = createSpeedMeter();
  assert.equal(meter.fps(), 0);
  meter.add(10, 0);
  assert.equal(meter.fps(), 0);
});

test("the line says the frame, the speed and the speed asked for", () => {
  const line = playingText({
    frame: 300,
    lastFrame: 12112,
    fps: 60,
    wantedSpeed: 2,
    paused: false,
  });
  assert.equal(line, "frame 300 of 12112, 60 frames/s (x2.0), speed asked x2.0");
});

test("a paused playback says so", () => {
  const line = playingText({ frame: 300, lastFrame: 0, fps: 0, wantedSpeed: 0, paused: true });
  assert.equal(line, "frame 300, paused");
});
