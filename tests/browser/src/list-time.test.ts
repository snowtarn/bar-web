import assert from "node:assert/strict";
import { test } from "node:test";
import { listSeconds } from "./list-time.ts";

test("a list time reads as seconds, with hours from an hour", () => {
  assert.equal(listSeconds("12:03"), 723);
  assert.equal(listSeconds("1:02:03"), 3723);
});

test("an empty or other text is no time", () => {
  assert.ok(Number.isNaN(listSeconds("")));
  assert.ok(Number.isNaN(listSeconds("soon")));
});
