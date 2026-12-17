import assert from "node:assert/strict";
import { test } from "node:test";
import { createMenuActions, menuRows, settingRows } from "./phone-menu.mjs";

test("the minimap row says what it will do", () => {
  const label = (minimapOn) => menuRows({ minimapOn }).find((r) => r.id === "minimap").label;
  assert.equal(label(true), "Hide the minimap");
  assert.equal(label(false), "Show the minimap");
});

test("BAR's settings window and keys go through the bridge, pause to the engine", () => {
  const sent = [];
  const acted = [];
  const act = createMenuActions({
    send: (line) => sent.push(line),
    act: (line) => acted.push(line),
    minimap: null,
  });
  act("bar-settings");
  act("keys");
  act("pause");
  assert.deepEqual(sent, ["toggle options", "toggle keybinds"]);
  assert.deepEqual(acted, ["pause"]); // an engine action, not the UI bridge's
});

test("the minimap row toggles the minimap", () => {
  const minimap = {
    visible: true,
    show(on) {
      this.visible = on;
    },
  };
  const act = createMenuActions({ send() {}, minimap });
  act("minimap");
  assert.equal(minimap.visible, false);
});

test("the frame rate row says what it will do and toggles the information", () => {
  const label = (frameOn) =>
    menuRows({ minimapOn: true, frameOn }).find((r) => r.id === "frame").label;
  assert.equal(label(true), "Hide the frame rate");
  assert.equal(label(false), "Show the frame rate");
  let toggled = 0;
  createMenuActions({ send() {}, frameInfo: { toggle: () => toggled++ } })("frame");
  assert.equal(toggled, 1);
});

// Range settings in memory: the names on.
const rangesWith = (...on) => {
  const state = new Set(on);
  return {
    isOn: (name) => state.has(name),
    set: (name, v) => (v ? state.add(name) : state.delete(name)),
  };
};

test("the settings list: the phone's switches with their state, BAR's window last", () => {
  const rows = settingRows(rangesWith("attackrange", "metalspots"));
  assert.deepEqual(
    rows.map((r) => [r.id, r.on]),
    [
      ["switch:attackrange", true],
      ["switch:defencerange", false],
      ["switch:allydefence", false],
      ["switch:sensorrange", false],
      ["switch:metalspots", true],
      ["switch:metalvalues", false],
      ["bar-settings", undefined],
    ],
  );
});

test("a switch flips its setting", () => {
  const ranges = rangesWith("metalvalues");
  const act = createMenuActions({ send() {}, minimap: null, ranges });
  act("switch:metalvalues");
  act("switch:sensorrange");
  assert.equal(ranges.isOn("metalvalues"), false);
  assert.equal(ranges.isOn("sensorrange"), true);
});
