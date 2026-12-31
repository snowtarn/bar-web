import assert from "node:assert/strict";
import { test } from "node:test";
import {
  groundLevelSetting,
  profileFor,
  steppedDown,
} from "../../../renderer/ts/scene/dist/index.js";
import { memoryStorage } from "../../shared/fake-storage.mjs";
import {
  autoLabel,
  automaticSpecular,
  automaticVoices,
  groundTexturesNote,
  groundTexturesSetting,
  qualitySetting,
  readSetting,
  reloadAddress,
  rendererNotice,
  rendererStart,
  rendererWhy,
  resolutionSetting,
  resourcesOn,
  resourcesStart,
  SETTINGS,
  scaleChoices,
  soundCostSetting,
  specularSetting,
  unavailable,
} from "./settings.mjs";

const params = (query = "") => new URLSearchParams(query);
const WEBGPU = { renderer: "webgpu", webgpu: "ok", webgl2: true };
const FALLBACK = { renderer: "webgl2", webgpu: "no-adapter", webgl2: true };

// A row's button text for `value` of `setting`, as the advanced section writes it.
const label = (name, value, setting, ctx = {}) => SETTINGS[name].row.label(value, setting, ctx);

test("every setting keeps its address parameter, values and default", () => {
  const defaults = Object.fromEntries(Object.entries(SETTINGS).map(([n, s]) => [n, s.fallback]));
  assert.deepEqual(defaults, {
    renderer: "auto",
    quality: "auto",
    scale: null,
    specular: "auto",
    groundtextures: "auto",
    voices: "auto",
    soundrate: "auto",
    orders: "1",
    teamcolours: "0",
    keepbar: "0",
    resources: null,
    cursors: "1",
    cursornames: "1",
  });
});

test("a setting: the address, else this device's choice, else the default", () => {
  const kept = memoryStorage({ "bar-web.renderer": "webgl2" });
  assert.equal(rendererStart(params("renderer=webgpu"), kept), "webgpu");
  assert.equal(rendererStart(params(), kept), "webgl2");
  assert.equal(rendererStart(params(), memoryStorage()), "auto");
});

test("the resource bars: off on a phone and on elsewhere, until the device or the address says", () => {
  const on = (layout, query, kept) =>
    resourcesOn({ layout, resources: resourcesStart(params(query), memoryStorage(kept)) });
  assert.deepEqual([on("phone"), on("laptop"), on("large")], [false, true, true]);
  assert.equal(on("phone", "follow=0"), false);
  assert.equal(on("phone", "", { "bar-web.resources": "1" }), true);
  assert.equal(on("laptop", "", { "bar-web.resources": "0" }), false);
  assert.equal(on("phone", "resources=1", { "bar-web.resources": "0" }), true);
});

test("only the address asks for the resource bars before a player is chosen", () => {
  const kept = memoryStorage({ "bar-web.resources": "1" });
  assert.equal(resourcesStart(params(), kept).asked, false);
  assert.equal(resourcesStart(params("resources=1"), memoryStorage()).asked, true);
});

test("a value that is not a choice counts as absent; scale takes any value", () => {
  const kept = memoryStorage({ "bar-web.voices": "16" });
  assert.equal(readSetting("voices", params("voices=99"), kept), "16");
  assert.equal(readSetting("scale", params("scale=1.25"), memoryStorage()), "1.25");
  assert.equal(readSetting("scale", params(), memoryStorage()), null);
});

test("automatic says what it does now; other values are written as they are", () => {
  assert.equal(autoLabel("auto", "medium"), "Auto · medium");
  assert.equal(autoLabel("auto", null), "Auto");
  assert.equal(autoLabel("high", "medium"), "high");
});

test("the renderer's buttons: automatic names what it draws with, one unavailable says why", () => {
  const r = { choice: FALLBACK };
  assert.equal(label("renderer", "auto", r), "Auto · WebGL2");
  assert.equal(label("renderer", "webgpu", r), "WebGPU");
  const chosen = { choice: { ...WEBGPU, renderer: "webgl2" } };
  assert.equal(label("renderer", "auto", chosen), "Auto · WebGPU");
  assert.equal(unavailable("webgpu", FALLBACK), "no graphics adapter offered");
  assert.equal(unavailable("webgl2", { ...WEBGPU, webgl2: false }), "not in this browser");
  assert.equal(
    SETTINGS.renderer.row.hint("webgl2", r, "WebGL2"),
    "Draw with WebGL2 (reloads at this moment)",
  );
});

test("why this renderer: chosen, automatic, or fallen back", () => {
  assert.equal(rendererWhy(WEBGPU, "auto"), "WebGPU, automatic");
  assert.equal(rendererWhy(FALLBACK, "webgl2"), "WebGL2, chosen");
  assert.equal(
    rendererWhy(FALLBACK, "auto"),
    "WebGL2, fallen back (WebGPU no graphics adapter offered)",
  );
});

test("a change reloads at the share link's moment, without the changed parameter", () => {
  const link = "https://x.test/watch/?rec=/r/&renderer=webgl2&t=120&cam=1,2,3";
  assert.equal(reloadAddress(link), "https://x.test/watch/?rec=%2Fr%2F&t=120&cam=1%2C2%2C3");
});

test("the renderer's toast: none for an automatic choice, a note for a chosen one", () => {
  const message = "This browser has WebGPU but offers it no graphics adapter.";
  assert.equal(rendererNotice({ ...WEBGPU, message: null }, "auto"), null);
  assert.equal(rendererNotice({ ...FALLBACK, message }, "auto"), null);
  assert.deepEqual(rendererNotice({ ...FALLBACK, message }, "webgl2"), {
    kind: "info",
    text: message,
  });
  const none = { renderer: null, webgpu: "no-adapter", message: "Nothing to draw with." };
  assert.equal(rendererNotice(none, "auto").kind, "warning");
});

// A quality setting over presets low/medium/high, with the profile's preset `profile.name`.
function quality(query = "", storage = memoryStorage()) {
  const profile = { name: "low" };
  const applied = [];
  const setting = qualitySetting({
    params: params(query),
    presets: ["low", "medium", "high"],
    profileQuality: () => profile.name,
    apply: (name) => applied.push(name),
    storage,
  });
  return { setting, applied, profile, storage };
}

test("automatic quality follows the device profile", () => {
  const { setting, applied, profile } = quality();
  profile.name = "medium";
  setting.reapply();
  assert.deepEqual(applied, ["low", "medium"]);
  assert.equal(label("quality", "auto", setting), "Auto · medium");
});

test("a chosen quality applies at once, is remembered, and the profile no longer changes it", () => {
  const { setting, applied, profile, storage } = quality();
  setting.choose("high");
  profile.name = "medium";
  setting.reapply();
  assert.deepEqual(applied, ["low", "high", "high"]);
  assert.equal(storage.items.get("bar-web.quality"), "high");
  assert.equal(quality("quality=medium", storage).setting.effective, "medium");
});

test("the fixed ratios offered go up to the screen's own", () => {
  assert.deepEqual(scaleChoices(3), [1, 1.5, 2, 3]);
  assert.deepEqual(scaleChoices(2.625), [1, 1.5, 2, 2.63]);
  assert.deepEqual(scaleChoices(1), [1]);
});

test("choosing a resolution applies it at once; automatic names the ratio drawn", () => {
  const applied = [];
  const r = resolutionSetting({ pixelRatio: 3, start: "auto", apply: (s) => applied.push(s) });
  assert.deepEqual(r.choices, ["auto", 1, 1.5, 2, 3]);
  assert.equal(label("scale", "auto", r, { viewer: { pixelRatio: 1.2247 } }), "Auto · 1.22×");
  r.choose(1.5);
  assert.equal(r.setting, 1.5);
  assert.deepEqual(applied, ["auto", 1.5]);
  assert.equal(label("scale", "auto", r, { viewer: { pixelRatio: 1.5 } }), "Auto");
  assert.equal(label("scale", 1.5, r), "1.5×");
});

function specular({ query = "", storage = memoryStorage(), profile = "standard" } = {}) {
  const reloads = [];
  const made = specularSetting({
    params: params(query),
    storage,
    profile: () => profile,
    reload: (address) => reloads.push(address),
  });
  return { ...made, reloads, storage };
}

test("automatic specular is off on a low profile only; a chosen value wins", () => {
  assert.equal(specular().on, true);
  assert.equal(specular({ profile: "low" }).why, "automatic, low device profile");
  assert.equal(specular({ profile: "low" }).on, false);
  assert.equal(specular({ query: "specular=on", profile: "low" }).on, true);
  assert.equal(specular({ query: "specular=off" }).why, "chosen");
  assert.equal(automaticSpecular(null).on, true);
  assert.equal(label("specular", "auto", specular({ profile: "low" })), "Auto · off");
  assert.equal(
    label("specular", "auto", specular({ query: "specular=on", profile: "low" })),
    "Auto · off",
  );
});

test("a specular change is remembered and reloads; the same value does nothing", () => {
  const made = specular({ query: "specular=on" });
  made.choose("on", "https://x.test/w/");
  made.choose("off", "https://x.test/w/?rec=r&specular=on&t=5");
  assert.equal(made.storage.items.get("bar-web.specular"), "off");
  assert.deepEqual(made.reloads, ["https://x.test/w/?rec=r&t=5"]);
});

const SCREEN = { pixelRatio: 2, shortSide: 900 };
const STANDARD = profileFor("standard", SCREEN, "hints", []);
const LOW = profileFor("low", SCREEN, "hints", ["2 GB of memory"]);
const LAPTOP = {
  memoryGb: 8,
  cores: 10,
  maxTextureSize: 16384,
  network: null,
  throughputMbps: null,
  fullBytes: null,
};
// The laptop on a link measured at `mbps`, with a 50 MB ground to fetch.
const onLink = (mbps) => ({ ...LAPTOP, throughputMbps: mbps, fullBytes: 50_000_000 });

function ground(query = "", storage = memoryStorage()) {
  const changes = [];
  const setting = groundTexturesSetting({
    params: params(query),
    storage,
    rule: { judge: groundLevelSetting, stepDown: steppedDown },
  });
  setting.onChange((choice) => changes.push(choice.level));
  return Object.assign(setting, { changes, storage }); // (a spread would freeze the getters)
}

test("automatic ground textures judge the device; a chosen value is kept", () => {
  assert.equal(ground().decide(STANDARD, LAPTOP).level, "full");
  const low = ground();
  low.decide(LOW, LAPTOP);
  assert.equal(low.level, "reduced");
  assert.match(low.why, /^automatic, low device profile/);
  const full = ground("groundtextures=full");
  assert.equal(full.decide(LOW, LAPTOP).level, "full");
  assert.equal(full.why, "chosen");
  assert.equal(full.stepDown(LOW), false);
});

test("an automatic ground steps down once on a low device, and up on a faster link", () => {
  const auto = ground();
  auto.decide(STANDARD, LAPTOP);
  assert.equal(auto.stepDown(STANDARD), false);
  assert.equal(auto.stepDown(LOW), true);
  assert.equal(auto.stepDown(LOW), false);
  const slow = ground();
  slow.decide(STANDARD, onLink(0.5));
  assert.equal(slow.stepUp(STANDARD, onLink(0.5)), false);
  assert.equal(slow.stepUp(STANDARD, onLink(200)), true);
  assert.equal(slow.level, "full");
  assert.equal(slow.stepUp(STANDARD, onLink(0.5)), false);
});

test("a ground change is remembered and tells the new level, once the device is judged", () => {
  const early = ground("groundtextures=full");
  early.choose("full");
  early.choose("reduced");
  assert.deepEqual(early.changes, []);
  assert.equal(early.decide(STANDARD, LAPTOP).level, "reduced");
  early.choose("full");
  assert.equal(early.storage.items.get("bar-web.groundtextures"), "full");
  assert.deepEqual(early.changes, ["full"]);
  const auto = ground("groundtextures=reduced");
  auto.decide(LOW, LAPTOP);
  auto.choose("auto");
  assert.deepEqual(auto.changes, ["reduced"]);
  assert.match(auto.why, /^automatic, low device profile/);
});

test("the ground's automatic level is the one auto would draw, also beside a chosen one", () => {
  const chosen = ground("groundtextures=full");
  assert.equal(chosen.automaticLevel, null);
  chosen.decide(LOW, LAPTOP);
  const auto = ground("");
  auto.decide(LOW, LAPTOP);
  assert.equal(chosen.level, "full");
  assert.notEqual(auto.level, "full");
  assert.equal(chosen.automaticLevel, auto.level);
  assert.equal(auto.automaticLevel, auto.level);
});

test("the ground's label and note say the level drawn and why", () => {
  assert.equal(label("groundtextures", "auto", { automaticLevel: "full" }), "Auto · full");
  assert.equal(label("groundtextures", "auto", { automaticLevel: null }), "Auto");
  assert.equal(
    groundTexturesNote({ level: "none", why: "automatic, a slow link" }),
    "None: the map's own picture only, automatic, a slow link",
  );
  assert.equal(groundTexturesNote({ level: null, why: "" }), "Not chosen yet");
});

function soundCost({ query = "", storage = memoryStorage(), ...rest } = {}) {
  return soundCostSetting({ params: params(query), storage, ...rest });
}

test("automatic voices follow the profile, a touch device without one counts as low", () => {
  let profile = "standard";
  const { voices } = soundCost({ profile: () => profile });
  assert.equal(voices.effective, 32);
  profile = "low";
  assert.equal(voices.effective, 16);
  assert.equal(voices.why, "automatic, low device profile");
  assert.equal(automaticVoices(null, true).value, 16);
  assert.equal(automaticVoices(null, false).value, 32);
});

test("a chosen voice cap wins and is remembered; the address wins over it", () => {
  const storage = memoryStorage();
  soundCost({ storage, profile: () => "low" }).voices.choose("8");
  assert.equal(soundCost({ storage }).voices.effective, 8);
  assert.equal(soundCost({ storage }).voices.why, "chosen");
  assert.equal(label("voices", "auto", soundCost({ storage }).voices), "Auto · 32");
  assert.equal(soundCost({ query: "voices=16", storage }).voices.effective, 16);
});

test("the sample rate is BAR's own unless a lower one is chosen, and a change is announced", () => {
  const changes = [];
  const { rate } = soundCost({ onRate: () => changes.push(rate.effective) });
  assert.equal(rate.effective, 44100);
  rate.choose("24000");
  rate.choose("24000");
  assert.deepEqual(changes, [24000]);
  assert.equal(label("soundrate", "auto", rate), "Auto · 44.1 kHz");
  assert.equal(label("soundrate", "24000", rate), "24 kHz");
});
