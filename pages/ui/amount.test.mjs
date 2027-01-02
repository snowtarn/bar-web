import assert from "node:assert/strict";
import { test } from "node:test";
import { amount } from "./amount.mjs";

test("amounts are written short: 950, 1.2k, 12k, 1.3M", () => {
  assert.deepEqual([950, 1234, 12345, 1.3e6].map(amount), ["950", "1.2k", "12k", "1.3M"]);
});
