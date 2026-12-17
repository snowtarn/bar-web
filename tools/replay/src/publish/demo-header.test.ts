import assert from "node:assert/strict";
import { test } from "node:test";
import { demoTimes, isoDate } from "./demo-header.ts";

test("the time and length are read from the header", () => {
  const header = new Uint8Array(352);
  const view = new DataView(header.buffer);
  view.setBigUint64(296, 1_795_000_000n, true);
  view.setInt32(312, 1795, true);
  assert.deepEqual(demoTimes(header), { unixTime: 1_795_000_000, gameSeconds: 1795 });
});

test("a date is written in UTC to the second", () => {
  assert.equal(isoDate(0), "1970-01-01T00:00:00Z");
});
