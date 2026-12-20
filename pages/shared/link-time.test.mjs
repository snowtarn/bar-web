import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTime } from "./link-time.mjs";

test("a time reads as minutes and seconds, hours, or seconds", () => {
  assert.equal(parseTime("12:34"), 754 * 30);
  assert.equal(parseTime("1:02:05"), 3725 * 30);
  assert.equal(parseTime("90"), 2700);
  assert.equal(parseTime("soon"), null);
  assert.equal(parseTime(null), null);
});
