import assert from "node:assert/strict";
import { test } from "node:test";
import { profileFor } from "../viewer/device-profile.ts";
import {
  downloadSeconds,
  type GroundInputs,
  groundLevelFor,
  groundLevelSetting,
  steppedDown,
} from "./ground-level.ts";

const SCREEN = { pixelRatio: 2, shortSide: 900 };
const standard = profileFor("standard", SCREEN, "hints", ["no sign"]);
const low = profileFor("low", SCREEN, "hints", ["2 GB of memory"]);

const LINK = { saveData: false, effectiveType: "4g", downlinkMbps: 50 };

// A laptop with nothing unknown to hold it back.
const LAPTOP: GroundInputs = {
  memoryGb: 8,
  cores: 10,
  maxTextureSize: 16384,
  network: LINK,
  throughputMbps: 80,
  fullBytes: 60e6,
};
const level = (inputs: Partial<GroundInputs>, profile = standard) =>
  groundLevelFor(profile, { ...LAPTOP, ...inputs });

test("a laptop with no limit gets the full ground", () => {
  assert.deepEqual(level({}), { level: "full", why: ["no sign of a limit"] });
});

test("nothing known is no limit", () => {
  const unknown = { memoryGb: null, cores: null, maxTextureSize: null, network: null };
  assert.equal(level({ ...unknown, throughputMbps: null, fullBytes: null }).level, "full");
});

test("a low profile is reduced, and says why", () => {
  const choice = level({}, low);
  assert.equal(choice.level, "reduced");
  assert.deepEqual(choice.why, ["low device profile (2 GB of memory)"]);
});

test("little memory, few cores or a small texture limit make it reduced", () => {
  assert.deepEqual(level({ memoryGb: 4 }).why, ["4 GB of memory"]);
  assert.deepEqual(level({ cores: 2 }).why, ["2 cores"]);
  assert.deepEqual(level({ maxTextureSize: 4096 }).why, ["textures at most 4096 texels a side"]);
});

test("the network's hints: save data and slow links make it reduced", () => {
  const saving = { network: { ...LINK, saveData: true } };
  assert.deepEqual(level(saving).why, ["the browser asks to save data"]);
  const slow = { network: { ...LINK, effectiveType: "3g" } };
  assert.deepEqual(level(slow).why, ["a 3g connection"]);
});

test("the measured rate decides over the hinted one, by the time the download would take", () => {
  assert.equal(downloadSeconds({ ...LAPTOP, throughputMbps: 8 }), 60);
  assert.equal(downloadSeconds({ ...LAPTOP, throughputMbps: null }), 9.6);
  assert.equal(level({ throughputMbps: 8 }).level, "full");
  assert.deepEqual(level({ throughputMbps: 2 }).why, ["the ground would take 240 s to download"]);
  assert.equal(downloadSeconds({ ...LAPTOP, fullBytes: null }), null);
});

test("a very small device, a very slow link or save-data takes no ground", () => {
  assert.equal(level({ memoryGb: 2 }).level, "none");
  assert.equal(level({ memoryGb: 3 }).level, "reduced");
  assert.equal(level({ maxTextureSize: 2048 }).level, "none");
  assert.equal(level({ network: { ...LINK, effectiveType: "2g" } }).level, "none");
  assert.equal(level({ network: { ...LINK, saveData: true } }).level, "none");
});

test("a download of the full ground over 90 s is reduced, over 360 s none", () => {
  assert.equal(level({ throughputMbps: 2 }).level, "reduced"); // 240 s
  const none = level({ throughputMbps: 1 }); // 480 s
  assert.equal(none.level, "none");
  assert.deepEqual(none.why, ["the ground would take 480 s to download"]);
});

test("the lowest level any limit allows decides, and all reasons are given", () => {
  const choice = level({ memoryGb: 4, cores: 2, network: { ...LINK, saveData: true } });
  assert.equal(choice.level, "none");
  assert.deepEqual(choice.why, ["4 GB of memory", "2 cores", "the browser asks to save data"]);
});

test("the setting overrides the device when it is full or reduced", () => {
  assert.equal(groundLevelSetting("reduced", standard, LAPTOP).level, "reduced");
  assert.equal(groundLevelSetting("full", low, LAPTOP).level, "full");
  assert.equal(groundLevelSetting("auto", low, LAPTOP).level, "reduced");
});

test("a device made low steps down from full, and a standard profile leaves it", () => {
  const full = level({});
  assert.equal(steppedDown(full, standard), full);
  assert.equal(steppedDown(full, low).level, "reduced");
  const reduced = level({ memoryGb: 4 });
  assert.equal(steppedDown(reduced, standard), reduced);
  const none = level({ memoryGb: 2 });
  assert.equal(steppedDown(none, low), none);
});
