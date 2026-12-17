import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AUTO_READY_URL } from "./luaui-auto-ready.mjs";

const AUTO_READY_WIDGET = readFileSync(new URL(AUTO_READY_URL), "utf8");

test("the widget gives the engine's own force-start command", () => {
  assert.match(AUTO_READY_WIDGET, /Spring\.SendCommands\("forcestart"\)/);
});

test("it acts only where players place their start, before the game, for a player", () => {
  assert.match(AUTO_READY_WIDGET, /Game\.startPosType == CHOOSE_IN_GAME/);
  assert.match(AUTO_READY_WIDGET, /Spring\.GetGameFrame\(\) == 0/);
  assert.match(AUTO_READY_WIDGET, /not Spring\.GetSpectatingState\(\)/);
});

test("it asks again only after a pause", () => {
  assert.match(AUTO_READY_WIDGET, /updates % RETRY_UPDATES ~= 1/);
});
