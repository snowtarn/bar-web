import assert from "node:assert/strict";
import { test } from "node:test";
import { hidesAt } from "./hiding.ts";

const eastOf = (edge: number) => (x: number) => x >= edge;

test("a unit not shown hides where the team sees all around, not at the edge of its sight", () => {
  assert.ok(hidesAt(eastOf(0), 500, 0));
  assert.ok(!hidesAt(eastOf(0), 50, 0));
  assert.ok(!hidesAt(eastOf(0), -500, 0));
});
