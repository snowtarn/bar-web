import assert from "node:assert/strict";
import { test } from "node:test";
import {
  browserMajor,
  connectionType,
  drivenByTool,
  entryEvent,
  firstPictureEvent,
  initialContext,
  openEvent,
  profileName,
  rendererName,
  replayIdOf,
  replayInAddress,
} from "./events.mjs";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";

test("the first picture's link speed is null before it was measured", () => {
  assert.deepEqual(firstPictureEvent(812.4, { throughputMbit: null }), {
    name: "first_picture",
    ms: 812,
    mbit: null,
  });
  assert.equal(firstPictureEvent(5, { throughputMbit: 12.34 }).mbit, 12.3);
  assert.equal(firstPictureEvent(5, null).mbit, null);
});

test("the first picture says how long each step of the load took", () => {
  const event = firstPictureEvent(900, null, { renderer: 300.4, frame: 500.6 });
  assert.equal(event.renderer_ms, 300);
  assert.equal(event.frame_ms, 501);
});

test("the entry says the navigation and where from, never another site's name", () => {
  const origin = "https://site.example";
  const entry = (nav, referrer) => entryEvent(nav, referrer, origin);
  assert.deepEqual(entry("navigate", ""), {
    name: "entry",
    nav: "navigate",
    from: "none",
    browser_major: undefined,
  });
  assert.equal(entry("reload", `${origin}/replays?all=1`).from, "replays");
  assert.equal(entry("navigate", `${origin}/`).from, "root");
  assert.equal(entry("navigate", "https://forum.example/thread/1").from, "external");
  assert.equal(entry("navigate", `${origin}/Weird_Path`).from, "other");
  assert.equal(entry("something", "").nav, "navigate");
});

test("a browser's major version is its own product's, not one it also names", () => {
  const webkit = "Mozilla/5.0 (X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  const major = (rest) => browserMajor(`${webkit} ${rest}`);
  assert.equal(major("Version/15.1 Mobile/15E148 Safari/604.1"), 15);
  assert.equal(major("Version/18.1 Safari/605.1.15"), 18);
  assert.equal(major("CriOS/131.0.1.2 Mobile/15E148 Safari/604.1"), 131);
  assert.equal(major("FxiOS/133.0 Mobile/15E148 Safari/605.1.15"), 133);
  assert.equal(major("Chrome/131.0.0.0 Safari/537.36 Edg/130.0.0.0"), 130);
  assert.equal(major("SamsungBrowser/25.0 Chrome/121.0.0.0 Safari/537.36"), 25);
  assert.equal(major("HeadlessChrome/131.0.0.0 Safari/537.36"), 131);
  assert.equal(major("Mobile/15E148"), undefined);
  assert.equal(browserMajor(undefined), undefined);
});

test("the replay id comes from the manifest, and only in its form", () => {
  assert.equal(replayIdOf({ replay: { id: ID } }), ID);
  assert.equal(replayIdOf({ replay: { id: "Player name" } }), "");
  assert.equal(replayIdOf({}), "");
});

test("opening a replay says its length in seconds", () => {
  assert.deepEqual(openEvent({ frames: { first: 0, last: 11970, perSecond: 30 } }), {
    name: "open",
    length: 399,
  });
});

test("the context starts with what the page knows before a replay", () => {
  const touch = () => ({ matches: true });
  const navigator = { connection: { effectiveType: "3g" }, hardwareConcurrency: 8 };
  assert.deepEqual(initialContext("watch", navigator, touch, { devicePixelRatio: 2.625 }), {
    cores: 8,
    memoryGb: undefined,
    pixelRatio: 2.63,
    page: "watch",
    replay: "",
    renderer: "none",
    profile: "unknown",
    connection: "3g",
    input: "touch",
    automated: undefined,
    release: undefined,
  });
  assert.equal(initialContext("watch", { webdriver: true }, touch, {}).automated, true);
});

test("a browser with our test tools' mark in its user agent is automated", () => {
  const agent = "Mozilla/5.0 (Macintosh) Chrome/143.0.0.0 Safari/537.36 bar-web-test";
  assert.equal(drivenByTool({ userAgent: agent }), true);
  assert.equal(drivenByTool({ userAgent: "Mozilla/5.0 (Macintosh) Chrome/143.0.0.0" }), false);
  assert.equal(drivenByTool({ webdriver: true }), true);
});

test("the replay the address names, or none", () => {
  const id = "0123456789abcdef0123456789abcdef";
  assert.equal(replayInAddress(`https://site.example/replays/watch/${id}`), id);
  assert.equal(replayInAddress(`https://site.example/replays/engine?replay=${id}`), id);
  assert.equal(replayInAddress("https://site.example/replays/watch/nonsense"), "");
  assert.equal(replayInAddress(undefined), "");
});

test("names outside the lists become their default", () => {
  assert.equal(connectionType({ connection: { effectiveType: "5g" } }), "unknown");
  assert.equal(connectionType({}), "unknown");
  assert.equal(rendererName({ renderer: "webgpu" }), "webgpu");
  assert.equal(rendererName({ renderer: "webgl2" }), "webgl2");
  assert.equal(profileName("low"), "low");
  assert.equal(profileName("ultra"), "unknown");
});
