import assert from "node:assert/strict";
import { test } from "node:test";
import { TargetKind } from "../../../renderer/ts/scene/dist/index.js";
import { bytesPerCall, FRAME_CALLS } from "../../../renderer/ts/scene/src/testing/alloc-meter.ts";
import {
  followsCommand,
  followsNow,
  labelsOf,
  luaButton,
  moveLine,
  pictureAt,
  picturesOf,
  viewPoint,
} from "./barui.mjs";

test("a point on the canvas is LuaUI's, y up from the bottom", () => {
  assert.deepEqual(viewPoint([10.4, 30], 720), [10, 690]);
});

test("the DOM's buttons are LuaUI's left, middle and right", () => {
  assert.deepEqual([0, 1, 2].map(luaButton), [1, 2, 3]);
});

test("a picture's place is given in CSS pixels from the top left", () => {
  const vertices = Float32Array.from([10, 20, 0, 0, 1, 1, 1, 0, 30, 60, 1, 1, 1, 1, 1, 0]);
  const op = { kind: "tri", texture: "unitpics/armsolar.dds", vertices, panel: "gui_a.lua" };
  const [picture] = picturesOf([op], 100);
  assert.deepEqual(picture, {
    texture: "unitpics/armsolar.dds",
    rect: [10, 40, 30, 80],
    panel: "gui_a.lua",
  });
});

// A textured rectangle in LuaUI's pixels, y up.
const pictureOf = (x0, y0, x1, y1) => {
  const corner = (x, y) => [x, y, 0, 0, 1, 1, 1, 1];
  const vertices = Float32Array.from([...corner(x0, y0), ...corner(x1, y0), ...corner(x1, y1)]);
  return { kind: "tri", texture: "unitpics/armsolar.dds", vertices };
};

test("a point is on a panel when it is inside a picture's rectangle", () => {
  const ops = [{ kind: "text" }, pictureOf(10, 20, 30, 60), pictureOf(50, 0, 70, 10)];
  assert.equal(pictureAt(ops, 100, [20, 50]), true);
  assert.equal(pictureAt(ops, 100, [60, 95]), true);
  assert.equal(pictureAt(ops, 100, [40, 50]), false);
  assert.equal(pictureAt(ops, 100, [20, 30]), false);
});

test("asking in each frame whether a panel lies at a point makes next to no garbage", () => {
  const ops = Array.from({ length: 300 }, () => pictureOf(10, 20, 30, 60));
  const at = [0, 0];
  const bytes = bytesPerCall(() => pictureAt(ops, 100, at), FRAME_CALLS);
  assert.ok(bytes < 200, `${bytes} bytes a frame`);
});

test("a label's text is without BAR's colour codes, its place in CSS pixels", () => {
  const bytes = Uint8Array.from([255, 1, 2, 3, 77, 111, 118, 101]);
  const [label] = labelsOf(
    [{ kind: "text", bytes, x: 10, y: 90, size: 20, panel: "gui_a.lua" }],
    100,
  );
  assert.deepEqual(label, { text: "Move", at: [20, 4], size: 20, panel: "gui_a.lua" });
});

test("the page follows every command the GUI holds: buildings, orders and BAR's own", () => {
  assert.ok(followsCommand(-42));
  assert.ok(followsCommand(10)); // move
  assert.ok(followsCommand(10100)); // BAR's area mex
  assert.ok(!followsCommand(0));
});

test("the pointer's line names the unit or feature under it and the ground's point", () => {
  const unit = { kind: TargetKind.Unit, id: 42, ground: [100.25, 20, 300] };
  assert.equal(moveLine([300, 200], unit), "move 300 200 unit 42 ground 100.3 20.0 300.0");
  const feature = { kind: TargetKind.Feature, id: 7, ground: [1, 2, 3] };
  assert.equal(moveLine([1, 2], feature), "move 1 2 feature 7 ground 1.0 2.0 3.0");
  assert.equal(
    moveLine([1, 2], { kind: TargetKind.Ground, ground: [1, 2, 3] }),
    "move 1 2 ground 1.0 2.0 3.0",
  );
  assert.equal(moveLine([1, 2], null), "move 1 2");
});

test("the GUI's command is followed with the orders feature, and not while a press is dragged", () => {
  const orders = { choose() {} };
  assert.equal(followsNow(orders, { kind: "idle" }), true);
  assert.equal(followsNow(orders, { kind: "drag", drag: "box" }), false);
  assert.equal(followsNow(null, { kind: "idle" }), false);
});
