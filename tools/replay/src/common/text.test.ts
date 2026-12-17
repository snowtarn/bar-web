import assert from "node:assert/strict";
import { test } from "node:test";
import { type Canvas, drawText, fitted, textWidth } from "./text.ts";

const blank = (width: number, height: number): Canvas => ({
  width,
  height,
  data: new Uint8Array(width * height * 3),
});

const lit = (canvas: Canvas) => canvas.data.filter((v) => v > 0).length;

test("a longer text is wider, a bigger size is wider", () => {
  assert.ok(textWidth("Hello world", 20) > textWidth("Hello", 20));
  assert.ok(textWidth("Hello", 40) > textWidth("Hello", 20));
});

test("text is drawn in its colour inside the canvas", () => {
  const canvas = blank(120, 40);
  drawText(canvas, "Hi", 4, 30, 30, [255, 0, 0]);
  assert.ok(lit(canvas) > 100);
  assert.ok(
    canvas.data.every((v, i) => (i % 3 === 0 ? true : v === 0)),
    "only red is set",
  );
});

test("text drawn off the canvas changes nothing", () => {
  const canvas = blank(50, 20);
  drawText(canvas, "Hi", 200, 400, 30, [255, 255, 255]);
  assert.equal(lit(canvas), 0);
});

test("a name too long for its room ends with an ellipsis, a short one is kept", () => {
  assert.equal(fitted("Ann", 30, 300), "Ann");
  const cut = fitted("A very long player name indeed", 30, 200);
  assert.ok(cut.endsWith("…"));
  assert.ok(textWidth(cut, 30) <= 200);
});

test("characters the font lacks are left out", () => {
  assert.equal(fitted("a\u0007b", 30, 300), "ab");
});
