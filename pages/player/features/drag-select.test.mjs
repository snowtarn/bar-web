import assert from "node:assert/strict";
import { test } from "node:test";
import { createHost } from "./host.mjs";
import { createInputMode } from "./input-mode.mjs";
import { orders } from "./orders.mjs";
import { selection } from "./selection.mjs";

// The left-button routing of a skirmish with the page's selection and orders features: a press
// that starts a box, whatever is selected, and the one that gives a command that is chosen.
const OWN = 0;
const UNITS = { 1: "builder", 2: "factory", 3: "pawn", 4: "pawn", 5: "enemy" };
const INSIDE_BOX = [3, 4];

const element = () => ({ style: {}, append() {}, remove() {}, hidden: false });

function stubDocument() {
  globalThis.document = { createElement: element };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
}

// A page with `selected` units selected; the box pick finds units 3, 4 and the enemy 5.
function page(selected) {
  const viewer = {
    pixelRatio: 1,
    selection: [...selected],
    setSelection(ids) {
      this.selection = [...ids];
    },
    pick: () => -1,
    pickBox: () => [...INSIDE_BOX, 5],
    units: { team: (id) => (id === 5 ? 1 : OWN), def: (id) => UNITS[id] },
  };
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {} };
  const channel = {
    select: () => true,
    settled: () => false,
    engineSelection: () => null,
    commandClick: () => true,
    defaultClick: () => true,
  };
  const mode = createInputMode();
  const context = { viewer, channel, canvas, root: element(), mode, playerTeam: OWN };
  const where = { mode: "skirmish", device: "desktop", offers: ["orders", "selection"] };
  return { viewer, mode, host: createHost([selection, orders], where, context) };
}

const at = (x, y, extra = {}) => ({ button: 0, clientX: x, clientY: y, ...extra });

function dragBox(host) {
  const taken = host.pointerDown(at(20, 20));
  host.pointerMove(at(120, 90));
  host.pointerMove(at(240, 200));
  host.pointerUp(at(240, 200));
  return taken;
}

for (const [what, selected] of [
  ["nothing", []],
  ["a unit", [3]],
  ["a builder", [1]],
  ["a factory", [2]],
  ["several units", [1, 2, 3]],
]) {
  test(`a left drag boxes the player's own units with ${what} selected`, () => {
    stubDocument();
    const { host, viewer, mode } = page(selected);
    assert.equal(dragBox(host), true);
    assert.deepEqual(viewer.selection, INSIDE_BOX);
    assert.equal(mode.state.kind, "idle");
    assert.deepEqual(host.presses().taken, { selection: 1 });
  });
}

test("Shift adds the box to the selection and Ctrl takes it from it", () => {
  stubDocument();
  const { host, viewer } = page([1, 3]);
  host.pointerDown(at(20, 20));
  host.pointerUp(at(240, 200, { shiftKey: true }));
  assert.deepEqual(viewer.selection, [1, 3, 4]);
  host.pointerDown(at(20, 20));
  host.pointerUp(at(240, 200, { ctrlKey: true }));
  assert.deepEqual(viewer.selection, [1]);
});

test("with a command chosen a left press is the command's, not a box", () => {
  stubDocument();
  const { host, viewer, mode } = page([1]);
  mode.send({ type: "choose-command", commandId: 20 });
  assert.equal(host.pointerDown(at(20, 20)), true);
  host.pointerUp(at(240, 200));
  assert.deepEqual(host.presses().taken, { orders: 1 });
  assert.deepEqual(viewer.selection, [1]);
});
