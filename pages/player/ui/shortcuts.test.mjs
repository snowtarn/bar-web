import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMERA_KEYS, PLAY_CAMERA_KEYS } from "../../../renderer/ts/scene/dist/index.js";
import { shortcutOf, shortcutSections, shortcutsFor } from "./shortcuts.mjs";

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
    shortcutsFor().map((s) => [[s.label]]),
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

const steps = shortcutsFor({ recorded: true });
const secondsOf = (key) => shortcutOf(press(key), steps)?.seconds ?? null;

test("where the playback goes back, J and L step 5 seconds and comma and period 1 second", () => {
  assert.equal(secondsOf("j"), -5);
  assert.equal(secondsOf("L"), 5);
  assert.equal(secondsOf(","), -1);
  assert.equal(secondsOf("."), 1);
});

test("N goes to the next fight where the playback goes back, and ? shows the list anywhere", () => {
  assert.equal(shortcutOf(press("n"), steps)?.id, "fight");
  assert.equal(idOf(press("n")), null);
  assert.equal(idOf(press("?")), "keys");
});

test("elsewhere the step keys do nothing and are not listed", () => {
  assert.equal(idOf(press("j")), null);
  assert.equal(idOf(press(".")), null);
  const listed = shortcutSections(null, steps)[0].rows.map(([, does]) => does);
  assert.ok(listed.includes("Back 5 seconds"));
  assert.ok(!shortcutSections()[0].rows.some(([, does]) => does === "Back 5 seconds"));
});
