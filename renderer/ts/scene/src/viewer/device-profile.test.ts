import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type DeviceHints,
  type Measured,
  ProfileWatch,
  profileFor,
  profileSetting,
  startingProfile,
} from "./device-profile.ts";

const PHONE_SCREEN = { pixelRatio: 3, shortSide: 280 };
const MAC_SCREEN = { pixelRatio: 2, shortSide: 982 };

// An old phone (Huawei P8 Lite 2017) and a Mac, as their browsers describe them.
const PHONE: DeviceHints = {
  cores: 8,
  memoryGb: 2,
  gpu: "ANGLE (ARM, Mali-T830, OpenGL ES 3.2)",
  timerQuery: false,
  screen: PHONE_SCREEN,
};
const MAC: DeviceHints = {
  cores: 12,
  memoryGb: 8,
  gpu: "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)",
  timerQuery: true,
  screen: MAC_SCREEN,
};

const slow: Measured = { frameMs: 60, scaleAtMin: true, decodeLimited: false };
const fast: Measured = { frameMs: 16.7, scaleAtMin: false, decodeLimited: false };
const limited: Measured = { frameMs: 16.7, scaleAtMin: false, decodeLimited: true };

// Feeds `m` for `seconds`; the last change, or null.
function feed(watch: ProfileWatch, m: Measured, seconds: number) {
  let changed = null;
  for (let s = 0; s < seconds; s++) changed = watch.observe(m) ?? changed;
  return changed;
}

test("the phone starts low, for its GPU and its memory", () => {
  const p = startingProfile(PHONE);
  assert.equal(p.name, "low");
  assert.equal(p.by, "hints");
  assert.deepEqual(p.why, [
    "old phone GPU (ANGLE (ARM, Mali-T830, OpenGL ES 3.2))",
    "2 GB of memory",
  ]);
});

test("the Mac starts standard; a software renderer starts low", () => {
  assert.equal(startingProfile(MAC).name, "standard");
  assert.equal(startingProfile({ ...MAC, gpu: "SwiftShader Device (Subzero)" }).name, "low");
});

test("low: the low preset, the scale at most 1.5, half-size textures, the minimap 4 times a second", () => {
  const p = profileFor("low", PHONE_SCREEN, "hints", []);
  assert.deepEqual(
    [p.quality, p.scale, p.textureSize, p.minimapHz],
    ["low", { min: 1, max: 1.5 }, "half", 4],
  );
  const s = profileFor("standard", MAC_SCREEN, "hints", []);
  assert.deepEqual(
    [s.quality, s.scale, s.textureSize, s.minimapHz],
    ["medium", { min: 1, max: 2 }, "half", 0],
  );
});

test("a standard device slow at the lowest scale becomes low after a few seconds, and says why", () => {
  const watch = new ProfileWatch(startingProfile(MAC), MAC_SCREEN);
  assert.equal(feed(watch, slow, 4), null);
  const changed = feed(watch, slow, 1);
  assert.equal(changed?.name, "low");
  assert.equal(changed?.by, "measured");
  assert.deepEqual(changed?.why, ["frames slow (60 ms) at the lowest render scale"]);
});

test("slow frames above the lowest scale are the scale's to fix, not the profile's", () => {
  const watch = new ProfileWatch(startingProfile(MAC), MAC_SCREEN);
  assert.equal(feed(watch, { ...slow, scaleAtMin: false }, 30), null);
});

test("a decoder that cannot keep real time makes a device low", () => {
  const watch = new ProfileWatch(startingProfile(MAC), MAC_SCREEN);
  assert.equal(feed(watch, limited, 5)?.name, "low");
});

test("a device guessed low that draws fast becomes standard; one measured low stays low", () => {
  const guessed = new ProfileWatch(startingProfile(PHONE), PHONE_SCREEN);
  assert.equal(feed(guessed, fast, 15)?.name, "standard");
  const measured = new ProfileWatch(startingProfile(MAC), MAC_SCREEN);
  feed(measured, slow, 5);
  assert.equal(feed(measured, fast, 60), null);
  assert.equal(measured.profile.name, "low");
});

test("without frame times (a fixed scale) only the decoder counts", () => {
  const watch = new ProfileWatch(startingProfile(PHONE), PHONE_SCREEN);
  assert.equal(feed(watch, { ...fast, frameMs: -1 }, 60), null);
  const mac = new ProfileWatch(startingProfile(MAC), MAC_SCREEN);
  assert.equal(feed(mac, { ...limited, frameMs: -1 }, 5)?.name, "low");
});

test("a profile given in the address is kept", () => {
  assert.equal(profileSetting("low"), "low");
  assert.equal(profileSetting("auto"), null);
  assert.throws(() => profileSetting("tiny"));
  const watch = new ProfileWatch(profileFor("standard", MAC_SCREEN, "address", []), MAC_SCREEN);
  assert.equal(feed(watch, slow, 30), null);
});
