import assert from "node:assert/strict";
import { test } from "node:test";
import { clock } from "./clock.mjs";

test("the clock shows minutes and seconds, and hours when there are any", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(30 * 754), "12:34");
  assert.equal(clock(30 * 3725), "1:02:05");
});
