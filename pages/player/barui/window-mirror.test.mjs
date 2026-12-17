import assert from "node:assert/strict";
import { test } from "node:test";
import { mirrorToWindow, rangeLines, volumeLines } from "./window-mirror.mjs";

test("a range toggle switches each of its widgets", () => {
  assert.deepEqual(rangeLines("attackrange", false), ["widget off Attack Range GL4"]);
  assert.deepEqual(rangeLines("sensorrange", true), [
    "widget on Sensor Ranges Radar",
    "widget on Sensor Ranges Sonar",
    "widget on Sensor Ranges LOS",
  ]);
  assert.deepEqual(rangeLines("metalspots", true), [], "BAR's window has no switch for it");
});

test("a volume is sent when it differs from what the window has", () => {
  const sound = { volume: (name) => (name === "master" ? 0.26 : 1) };
  const sent = {
    snd_volbattle_options: 100,
    snd_volgeneral: 100,
    snd_volui: 100,
    snd_volmusic: 100,
  };
  assert.deepEqual(volumeLines(sound, sent), ["config snd_volmaster 26"]);
  assert.deepEqual(volumeLines(sound, sent), []);
});

test("the page's toggles and volumes reach the bridge as lines", () => {
  const listeners = { ranges: null, sound: null };
  const ranges = { onChange: (f) => (listeners.ranges = f) };
  const sound = { onChange: (f) => (listeners.sound = f), volume: () => 0.5 };
  const lines = [];
  mirrorToWindow({ ranges, sound, send: (line) => lines.push(line) });
  listeners.ranges("defencerange", true);
  listeners.sound();
  assert.deepEqual(lines, [
    "widget on Defense Range GL4",
    "config snd_volmaster 50",
    "config snd_volbattle_options 50",
    "config snd_volgeneral 50",
    "config snd_volui 50",
    "config snd_volmusic 50",
  ]);
});
