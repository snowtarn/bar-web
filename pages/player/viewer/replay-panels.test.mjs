import assert from "node:assert/strict";
import { test } from "node:test";
import { barui } from "../barui/barui.mjs";
import { ADMITTED_PANELS } from "../barui/luaui-barui.mjs";
import { activeFeatures } from "../features/host.mjs";
import {
  PHONE_LIVE_PANELS,
  panelsOf,
  REPLAY_PANELS,
  replayLuaUI,
  showsBarPlayers,
} from "./replay-panels.mjs";

test("a replay has BAR's panels on a computer and the stub on a touch screen", () => {
  assert.equal(replayLuaUI({ coarse: false }), "barui");
  assert.equal(replayLuaUI({ coarse: true }), "stub");
});

test("the replay's panels are admitted ones, and none gives orders", () => {
  const admitted = ADMITTED_PANELS.map((p) => p.file);
  assert.ok(REPLAY_PANELS.every((file) => admitted.includes(file)));
  assert.ok(!REPLAY_PANELS.some((file) => /order|grid|idle|unitgroups/.test(file)));
});

test("a live battle on a desktop has the replay's panels: the interface's chat view is its chat", () => {
  assert.deepEqual(panelsOf({ live: true, phone: false }), REPLAY_PANELS);
  assert.ok(!REPLAY_PANELS.includes("gui_chat.lua"));
});

test("a replay and a live battle run BAR's music widget, whose tracks the page plays", () => {
  assert.ok(REPLAY_PANELS.includes("gui_advplayerslist_music_new.lua"));
});

test("BAR's panels run in a replay offering only the UI channel", () => {
  const where = { mode: "replay", device: "desktop", offers: ["uiPanels"] };
  assert.deepEqual(
    activeFeatures([barui], where).map((f) => f.id),
    ["barui"],
  );
});

test("a live battle on a phone admits BAR's info panel only: our players overview and chat view", () => {
  const phone = panelsOf({ live: true, phone: true });
  assert.deepEqual(phone, PHONE_LIVE_PANELS);
  assert.ok(!phone.includes("gui_chat.lua")); // the interface's chat view, with a typing line
  assert.equal(showsBarPlayers(phone), false);
  assert.equal(showsBarPlayers(panelsOf({ live: true, phone: false })), true);
  assert.deepEqual(panelsOf({ live: false, phone: true }), REPLAY_PANELS);
});
