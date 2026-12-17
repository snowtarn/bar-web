import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMERA_KEYS, PLAY_CAMERA_KEYS } from "../../../renderer/ts/scene/dist/index.js";
import { SHORTCUTS, shortcutOf, shortcutSections } from "./shortcuts.mjs";

// A key press: `key`, on `target` (a field when it is "input"), with modifiers.
function press(key, { field = false, ...modifiers } = {}) {
  const target = { closest: (selector) => (field && selector.includes("input") ? {} : null) };
  return { key, target, ctrlKey: false, altKey: false, metaKey: false, ...modifiers };
}

const idOf = (e) => shortcutOf(e)?.id ?? null;

test("each shortcut's keys are its own, in either case", () => {
  assert.equal(idOf(press(" ")), "play");
  assert.equal(idOf(press("M")), "mute");
  assert.equal(idOf(press("m")), "mute");
  assert.equal(idOf(press("Escape")), "back");
  assert.equal(idOf(press("x")), null);
});

test("a field keeps its keys, except Escape", () => {
  assert.equal(idOf(press(" ", { field: true })), null);
  assert.equal(idOf(press("m", { field: true })), null);
  assert.equal(idOf(press("Escape", { field: true })), "back");
});

test("keys held with Ctrl, Alt or Meta are the browser's", () => {
  assert.equal(idOf(press("m", { ctrlKey: true })), null);
  assert.equal(idOf(press("m", { metaKey: true })), null);
});

test("the list shows every bound key, and the camera's from the renderer's table", () => {
  assert.equal(shortcutSections().length, 1); // no camera, no camera section
  const [playback, camera] = shortcutSections(CAMERA_KEYS);
  assert.deepEqual(
    playback.rows.map(([keys]) => keys),
    SHORTCUTS.map((s) => [[s.label]]),
  );
  assert.deepEqual(camera.rows, [
    [
      [
        ["W", "A", "S", "D"],
        ["↑", "←", "↓", "→"],
      ],
      "Move the camera",
    ],
    [[["Q", "E"]], "Turn the camera"],
    [[["R", "F"]], "Tilt the camera"],
    [[["+", "-"]], "Zoom in, out"],
  ]);
});

test("a game being played lists its own camera keys, and no move it has no key for", () => {
  const [, camera] = shortcutSections(PLAY_CAMERA_KEYS);
  assert.deepEqual(camera.rows, [
    [[["↑", "←", "↓", "→"]], "Move the camera"],
    [[["PgDn", "PgUp"]], "Zoom in, out"],
  ]);
});
