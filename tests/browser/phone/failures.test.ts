import assert from "node:assert/strict";
import { test } from "node:test";
import { falseChecks } from "./failures.ts";

const none = new Set<string>();

test("lists the paths of false booleans in the checked sections", () => {
  const results = { touch: { minimap: { opened: false, closed: true } }, desktop: { keys: false } };
  assert.deepEqual(falseChecks(results, none), ["touch.minimap.opened", "desktop.keys"]);
});

test("ignores sections that only report", () => {
  assert.deepEqual(falseChecks({ layout: { menuShown: false } }, none), []);
});

test("skips informational paths", () => {
  const results = { touch: { pinch: { yawChanged: false } } };
  assert.deepEqual(falseChecks(results, new Set(["touch.pinch.yawChanged"])), []);
});

test("asks the players list to scroll only where its rows fill it", () => {
  const menu = { taller: false };
  const players = { taller: false, reachedEnd: false };
  assert.deepEqual(falseChecks({ touch: { scroll: { menu, players } } }), [
    "touch.scroll.menu.taller",
    "touch.scroll.players.reachedEnd",
  ]);
});
