import assert from "node:assert/strict";
import { test } from "node:test";
import { failedChecks } from "./failures.ts";

test("every check with ok false is named by its path, nested or in a list", () => {
  const results = {
    search: { ok: true },
    filters: { sizes: { ok: false }, teamSize: { ok: true } },
    cards: [{ ok: true }, { ok: false }],
    note: "no ok here",
  };
  assert.deepEqual(failedChecks(results), ["filters.sizes", "cards[1]"]);
});

test("a result that passed, or holds no checks, has no failures", () => {
  assert.deepEqual(failedChecks({ a: { ok: true }, b: null, c: 3 }), []);
  assert.deepEqual(failedChecks({ ok: false }), ["(the result)"]);
});
