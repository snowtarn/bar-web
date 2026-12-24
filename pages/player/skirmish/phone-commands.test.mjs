import assert from "node:assert/strict";
import { test } from "node:test";
import { barModel, buttonOf, commandButtons, groupsHeld, moreBelow } from "./phone-commands.mjs";

const stop = { id: 0, type: 0, title: "Stop", action: "stop" };
const move = { id: 10, type: 10, title: "Move", action: "move" };
const dgun = { id: 105, type: 10, title: "Disintegrator", action: "manualfire" };
const fire = {
  id: 45,
  type: 5,
  title: "Fire state",
  state: 2,
  states: ["Hold fire", "Return fire", "Fire at will"],
};

test("a mode command shows its state and cycles; an icon is given at once; the others aim", () => {
  assert.deepEqual(buttonOf(fire), {
    id: 45,
    label: "Fire at will",
    disabled: false,
    kind: "mode",
    states: 3,
    state: 2,
  });
  assert.equal(buttonOf(stop).kind, "now");
  assert.equal(buttonOf(dgun).kind, "aim");
});

test("the main orders come first in their usual order, the modes last", () => {
  const labels = commandButtons([fire, dgun, move, stop]).map((b) => b.label);
  assert.deepEqual(labels, ["Stop", "Move", "D-Gun", "Fire at will"]);
});

test("a unit's own command, as the D-gun, is in the bar under its short name", () => {
  assert.ok(commandButtons([move, dgun]).some((b) => b.id === 105 && b.label === "D-Gun"));
});

test("with a selection the bar shows commands, with none the quick selections and groups", () => {
  assert.equal(barModel({ selected: true, commands: [stop], groups: [] }).kind, "commands");
  const quick = barModel({
    selected: false,
    commands: [stop],
    groups: [0, 0, 4, 0, 0, 0, 0, 0, 2],
  });
  assert.equal(quick.kind, "quick");
  assert.deepEqual(quick.groups, [
    { n: 3, size: 4 },
    { n: 9, size: 2 },
  ]);
});

test("empty groups are left out", () => {
  assert.deepEqual(groupsHeld([0, 0, 0]), []);
});

test("a list has more below until it is scrolled to its end", () => {
  const list = { scrollHeight: 400, clientHeight: 150 };
  assert.equal(moreBelow({ ...list, scrollTop: 0 }), true);
  assert.equal(moreBelow({ ...list, scrollTop: 249.5 }), false);
});
