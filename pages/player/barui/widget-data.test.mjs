import assert from "node:assert/strict";
import { test } from "node:test";
import { widgetFields } from "./widget-data.mjs";

const TEXT = `return {
	data = {
		["Health Bars GL4"] = {
			barHeight = 1.4,
			barScale = 1.3,
			drawWhenGuiHidden = false,
			variableBarSizes = true,
		},
		TeamPlatter = {
			opacity = 0.25,
		},
	},
}`;

test("reads the numbers of a widget with a name in brackets", () => {
  assert.deepEqual(widgetFields(TEXT, "Health Bars GL4"), {
    barHeight: 1.4,
    barScale: 1.3,
    drawWhenGuiHidden: false,
    variableBarSizes: true,
  });
});

test("reads a plain name, and a widget not in the text has no fields", () => {
  assert.deepEqual(widgetFields(TEXT, "TeamPlatter"), { opacity: 0.25 });
  assert.deepEqual(widgetFields(TEXT, "Missing"), {});
  assert.deepEqual(widgetFields(null, "TeamPlatter"), {});
});

test("reads nested tables, text and comments", () => {
  const text = `return { -- saved
  data = { ["Defense Range GL4"] = { enabled = { ally = { air = true, ground = false }, enemy = { air = false } }, note = "a\\"b" } } }`;
  assert.deepEqual(widgetFields(text, "Defense Range GL4"), {
    enabled: { ally: { air: true, ground: false }, enemy: { air: false } },
    note: 'a"b',
  });
});

test("a text it cannot read has no widgets", () => {
  assert.deepEqual(widgetFields("return { data = { X = { a = ", "X"), {});
  assert.deepEqual(widgetFields("print(1)", "X"), {});
});
