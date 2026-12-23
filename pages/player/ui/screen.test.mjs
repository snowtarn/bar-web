import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fullscreenLook,
  installedApp,
  offersFullscreen,
  onFullscreenChange,
  toggleFullscreen,
} from "./screen.mjs";

// A document whose full screen a request enters and an exit leaves (refuse: requests fail).
function fakeDocument({ refuse = false } = {}) {
  const doc = {
    fullscreenElement: null,
    exitFullscreen: async () => {
      doc.fullscreenElement = null;
    },
    documentElement: {
      requestFullscreen: async () => {
        if (refuse) throw new Error("not allowed");
        doc.fullscreenElement = doc.documentElement;
      },
    },
  };
  return doc;
}

test("the fullscreen button is offered where the browser has full screen, not in an app", () => {
  assert.equal(offersFullscreen({ supported: true, installed: false }), true);
  assert.equal(offersFullscreen({ supported: false, installed: false }), false); // iPhone
  assert.equal(offersFullscreen({ supported: true, installed: true }), false);
});

test("the button enters full screen, and leaves it on the next press", async () => {
  const doc = fakeDocument();
  assert.equal(await toggleFullscreen(doc), true);
  assert.equal(await toggleFullscreen(doc), false);
});

test("a refused request leaves the page as it was", async () => {
  assert.equal(await toggleFullscreen(fakeDocument({ refuse: true })), false);
});

test("the button says what a press does", () => {
  assert.deepEqual(fullscreenLook(false), { icon: "fullscreen", says: "Full screen" });
  assert.deepEqual(fullscreenLook(true), { icon: "fullscreen-exit", says: "Leave full screen" });
});

test("an installed app is told by its display mode", () => {
  const win = (mode, standalone = false) => ({
    matchMedia: (q) => ({ matches: q === `(display-mode: ${mode})` }),
    navigator: { standalone },
  });
  assert.equal(installedApp(win("fullscreen")), true);
  assert.equal(installedApp(win("standalone")), true);
  assert.equal(installedApp(win("browser")), false);
  assert.equal(installedApp(win("browser", true)), true); // iOS Home Screen
});

test("leaving by the system's gesture is told too, until stopped", () => {
  const doc = Object.assign(new EventTarget(), { fullscreenElement: {} });
  const told = [];
  const stop = onFullscreenChange((on) => told.push(on), doc);
  doc.fullscreenElement = null;
  doc.dispatchEvent(new Event("fullscreenchange"));
  stop();
  doc.dispatchEvent(new Event("fullscreenchange"));
  assert.deepEqual(told, [false]);
});
