import assert from "node:assert/strict";
import { test } from "node:test";
import { keepBarChoice, teamColourChoices } from "./gear-menu.mjs";
import { applyTeamColours, isOn } from "./settings.mjs";

const params = (query) => new URLSearchParams(query);

// A viewer that records what it is asked, and a menu button maker.
function viewer() {
  return {
    asked: [],
    setOneColourPerAllyTeam(on) {
      this.asked.push(on);
    },
  };
}
const choice = (label, title, onclick) => {
  const button = { label, title, onclick, dataset: {}, on: false };
  button.classList = { toggle: (_name, on) => (button.on = on) };
  return button;
};

test("each player keeps their own colour unless the address or the device says otherwise", () => {
  assert.equal(isOn("teamcolours", params("")), false);
  assert.equal(isOn("teamcolours", params("teamcolours=1")), true);
});

test("the setting is applied to the viewer at the start only when on", () => {
  const off = viewer();
  applyTeamColours(off, params(""));
  assert.deepEqual(off.asked, []);
  const on = viewer();
  applyTeamColours(on, params("teamcolours=1"));
  assert.deepEqual(on.asked, [true]);
});

test("the menu's toggle switches the viewer and shows the state", () => {
  const v = viewer();
  const [button] = teamColourChoices(v, params("teamcolours=0"), choice);
  assert.equal(button.on, false);
  button.onclick();
  assert.deepEqual(v.asked, [true]);
  assert.equal(button.on, true);
});

test("a viewer that cannot recolour gets no toggle", () => {
  assert.deepEqual(teamColourChoices({}, params(""), choice), []);
});

test("keeping the bar shown is offered on a laptop alone", () => {
  const page = (layout) => ({ layout, keepBar: false, setKeepBar() {} });
  const labels = (layout) => keepBarChoice(page(layout), choice).map((b) => b.label);
  assert.deepEqual(labels("laptop"), ["Keep the bar shown"]);
  assert.deepEqual(labels("phone"), []);
  assert.deepEqual(labels("large"), []);
});
