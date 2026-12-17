import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTINGS,
  defaultsHere,
  loadSettings,
  resetSettings,
  saveSettings,
  settingsFrom,
} from "./sound-settings.mjs";

test("nothing stored, or something unreadable, gives the defaults", () => {
  assert.deepEqual(settingsFrom(null), DEFAULT_SETTINGS);
  assert.deepEqual(settingsFrom("not json"), DEFAULT_SETTINGS);
});

test("stored volumes are kept within 0..1", () => {
  assert.deepEqual(settingsFrom('{"muted":true,"master":2,"effects":0.5,"interface":-1}'), {
    ...DEFAULT_SETTINGS,
    muted: true,
    master: 1,
    effects: 0.5,
    interface: 0,
  });
});

test("storage that throws (a private window) leaves the defaults and saves nothing", () => {
  const blocked = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.deepEqual(loadSettings(blocked, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
  assert.doesNotThrow(() => saveSettings(DEFAULT_SETTINGS, blocked));
});

test("music starts off where the connection does not allow it, until it is switched on", () => {
  const slow = defaultsHere(false);
  assert.equal(settingsFrom(null, slow).musicOn, false);
  assert.equal(settingsFrom('{"musicOn":true}', slow).musicOn, true);
});

test("the switches keep what was chosen; anything but true or false is the default", () => {
  assert.equal(settingsFrom('{"effectsOn":false}').effectsOn, false);
  assert.equal(settingsFrom('{"effectsOn":"no"}').effectsOn, true);
});

test("resetting gives this device's defaults and keeps muting as it was", () => {
  const changed = { ...DEFAULT_SETTINGS, muted: true, musicOn: true, master: 0.1 };
  assert.deepEqual(resetSettings(changed, defaultsHere(false)), {
    ...DEFAULT_SETTINGS,
    muted: true,
    musicOn: false,
  });
});
