import assert from "node:assert/strict";
import { test } from "node:test";
import { flatten, HELD_LISTS, parseDrawList, textRuns } from "./draw-list.mjs";

const bytesOf = (text) => new TextEncoder().encode(text);
const listOf = (...lines) => parseDrawList(bytesOf(`${lines.join("\n")}\n`));

// A quad 0..1 x 0..1 (GL_QUADS, 7): x y u v of each corner, its colour once (flags 2 | 4) or
// inherited (1 | 4).
const QUAD = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const corners = () => QUAD.map(([x, y]) => `${x} ${y} ${x} ${y}`).join(" ");
const quad = (rgba) => (rgba ? `6 7 4 ${rgba} ${corners()}` : `5 7 4 ${corners()}`);

test("the header gives the view, the list's number, the textures and the fonts", () => {
  const parsed = listOf(
    "U 3 1280 720 9",
    "X 1 unitpics/armcom.dds",
    "F 2 fonts/exo2-semibold.otf 24 5 1.7",
  );
  assert.deepEqual([parsed.width, parsed.height, parsed.number], [1280, 720, 9]);
  assert.equal(parsed.textures.get(1), "unitpics/armcom.dds");
  assert.deepEqual(parsed.fonts.get(2), {
    file: "fonts/exo2-semibold.otf",
    px: 24,
    outlinePx: 5,
    outlineWeight: 1.7,
  });
});

test("a definition by reference is the one the list before had; one it lacks is missing", () => {
  const before = listOf("U 3 10 10 1", `D d1`, `G 0 770 771 ${quad("255 0 0 255")}`, "E");
  const parsed = parseDrawList(
    bytesOf("U 3 10 10 2\n= d1\n= d2\nK d1 1 0 0 1 0 0 0 0 0 255 255 255 255\n"),
    before,
  );
  assert.equal(parsed.lists.get("d1"), before.lists.get("d1"));
  assert.deepEqual(parsed.missing, ["d2"]);
  assert.equal(flatten(parsed).length, 1);
});

test("a definition stays held after a list without it, until it is too old", () => {
  const first = listOf("U 3 10 10 1", "D d1", `G 0 770 771 ${quad("255 0 0 255")}`, "E");
  const without = parseDrawList(bytesOf("U 3 10 10 2\n"), first);
  const again = parseDrawList(bytesOf("U 3 10 10 3\n= d1\n"), without);
  assert.equal(again.lists.get("d1"), first.lists.get("d1"));
  assert.deepEqual(again.missing, []);
  const late = parseDrawList(bytesOf(`U 3 10 10 ${4 + HELD_LISTS}\n`), again);
  assert.equal(late.held.has("d1"), false);
});

test("each shape and text knows the panel that drew it, also inside a list", () => {
  const ops = flatten(
    listOf(
      "U 4 10 10 1",
      "D d1",
      `G 0 770 771 ${quad("255 0 0 255")}`,
      "E",
      "W gui_a.lua",
      `G 0 770 771 ${quad("255 0 0 255")}`,
      "W gui_b.lua",
      "K d1 1 0 0 1 0 0 0 0 0 255 255 255 255",
    ),
  );
  assert.deepEqual(
    ops.map((op) => op.panel),
    ["gui_a.lua", "gui_b.lua"],
  );
});

test("a quad on the screen is two triangles with its colour from 0..255 to 0..1", () => {
  const [op] = flatten(listOf("U 3 10 10", `G 1 770 771 ${quad("255 0 0 255")}`));
  assert.equal(op.vertices.length, 6 * 8);
  assert.equal(op.kind, "tri");
  assert.equal(op.texture, null); // texture 1 is not named in the header
  assert.deepEqual(op.blend, [770, 771]);
  assert.deepEqual(Array.from(op.vertices.subarray(8, 16)), [1, 0, 1, 0, 1, 0, 0, 1]);
});

test("a list is drawn through its call's transform, with the caller's texture and colour", () => {
  const parsed = listOf(
    "U 3 10 10",
    "X 3 unitpics/armcom.dds",
    "D d1",
    `G -1 0 0 ${quad()}`,
    "E",
    "K d1 2 0 0 2 10 20 3 770 771 0 255 0 255",
  );
  const [op] = flatten(parsed);
  assert.equal(op.texture, "unitpics/armcom.dds");
  assert.deepEqual(Array.from(op.vertices.subarray(8, 16)), [12, 20, 1, 0, 0, 1, 0, 1]);
});

test("a list called from a list takes both transforms", () => {
  const parsed = listOf(
    "U 3 10 10",
    "D d1",
    `G 0 770 771 2 7 4 0 0 0 255 0 0 1 0 1 1 0 1`,
    "E",
    "D d2",
    "K d1 1 0 0 1 5 0 0 0 0 -1 -1 -1 -1",
    "E",
    "K d2 1 0 0 1 0 7 0 770 771 255 255 255 255",
  );
  const [op] = flatten(parsed);
  assert.deepEqual(Array.from(op.vertices.subarray(0, 2)), [5, 7]);
});

test("text keeps its bytes and takes its call's place and scale", () => {
  const parsed = parseDrawList(
    bytesOf(
      "U 3 10 10\nD t1\nP 1 0.1 0 0 255 255 255 255 0 0 0 255 1 2\nhi\nE\nK t1 50 0 0 50 60 40 0 0 0 255 255 255 255\n",
    ),
  );
  const [op] = flatten(parsed);
  assert.equal(op.kind, "text");
  assert.deepEqual([op.x, op.y, op.size, op.flags], [60, 40, 5, 1]);
  assert.equal(new TextDecoder().decode(op.bytes), "hi");
});

test("lines become quads of their width", () => {
  const [op] = flatten(listOf("U 3 10 10", "L 770 771 2 2 1 2 255 255 255 255 0 0 10 0"));
  assert.equal(op.vertices.length, 6 * 8);
  const ys = [0, 1, 2, 3, 4, 5].map((i) => op.vertices[i * 8 + 1]);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [-1, 1]);
});

test("a fan, a strip and vertices with their own colours become triangles", () => {
  const fan = flatten(listOf("U 3 10 10", "G 0 770 771 2 6 5 0 0 0 255 0 0 1 0 1 1 0 1 -1 0"))[0];
  assert.equal(fan.vertices.length, 3 * 3 * 8);
  const strip = flatten(
    listOf(
      "U 3 10 10",
      "G 0 770 771 0 5 4 0 0 255 0 0 255 1 0 0 255 0 255 0 1 0 0 255 255 1 1 9 9 9 255",
    ),
  )[0];
  assert.equal(strip.vertices.length, 2 * 3 * 8);
  assert.deepEqual(Array.from(strip.vertices.subarray(8, 16)), [1, 0, 0, 0, 0, 1, 0, 1]);
});

test("a list called under the texture matrix has its texture coordinates moved", () => {
  const parsed = listOf(
    "U 3 10 10",
    "X 3 a.png",
    "D d1",
    `G -1 0 0 ${quad()}`,
    "E",
    "K d1 1 0 0 1 0 0 3 770 771 255 255 255 255 0.25 0.5",
  );
  const [op] = flatten(parsed);
  assert.deepEqual(Array.from(op.vertices.subarray(2, 4)), [0.25, 0.5]);
});

test("clip records are read", () => {
  const parsed = listOf("U 3 10 10", "S 1 2 3 4", "S");
  assert.deepEqual(
    flatten(parsed).map((op) => op.rect),
    [[1, 2, 3, 4], null],
  );
});

test("a text line's runs split at BAR's colour codes", () => {
  const bytes = Uint8Array.from([65, 255, 10, 20, 30, 66, 67, 8, 68]);
  assert.deepEqual(textRuns(bytes), [
    { colour: null, text: "A" },
    { colour: [10, 20, 30], text: "BC" },
    { colour: null, text: "D" },
  ]);
});
