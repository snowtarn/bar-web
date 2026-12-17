import assert from "node:assert/strict";
import { test } from "node:test";
import { closesMenu, menuPlace, withHeadings } from "./room-menu.mjs";

test("a group's items get its heading once; an ungrouped item after a group a divider", () => {
  const items = [
    { label: "Move to Team 2" },
    { label: "Easy", group: "Difficulty" },
    { label: "Hard", group: "Difficulty" },
    { label: "Armada", group: "Faction" },
    { label: "Remove" },
  ];
  assert.deepEqual(
    withHeadings(items).map((i) => i.heading ?? i.label),
    ["Move to Team 2", "Difficulty", "Easy", "Hard", "Faction", "Armada", "", "Remove"],
  );
});

test("Escape or a press outside closes the menu", () => {
  const wrapper = { contains: (target) => target === "inside" };
  assert.equal(closesMenu({ type: "keydown", key: "Escape" }, wrapper), true);
  assert.equal(closesMenu({ type: "keydown", key: "a" }, wrapper), false);
  assert.equal(closesMenu({ type: "pointerdown", target: "outside" }, wrapper), true);
  assert.equal(closesMenu({ type: "pointerdown", target: "inside" }, wrapper), false);
});

const WINDOW = { width: 1280, height: 800 };

test("a menu opens under its button, its right edge under the button's", () => {
  const spot = menuPlace({ top: 100, bottom: 132, right: 1100 }, WINDOW, 300);
  assert.deepEqual(spot, { top: 134, right: 180, maxHeight: 420 });
});

test("a menu that does not fit under its button opens over it", () => {
  const spot = menuPlace({ top: 500, bottom: 532, right: 1100 }, WINDOW, 300);
  assert.deepEqual(spot, { bottom: 302, right: 180, maxHeight: 420 });
});

test("a menu that fits on neither side takes the side with more room, and scrolls", () => {
  const small = { width: 1280, height: 500 };
  assert.deepEqual(menuPlace({ top: 300, bottom: 332, right: 1100 }, small, 400), {
    bottom: 202,
    right: 180,
    maxHeight: 290,
  });
  assert.equal(menuPlace({ top: 100, bottom: 132, right: 1100 }, small, 400).top, 134);
});
