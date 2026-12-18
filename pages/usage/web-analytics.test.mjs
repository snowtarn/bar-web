import assert from "node:assert/strict";
import { test } from "node:test";
import { BEACON, isBeacon } from "./web-analytics.mjs";

test("the beacon is ours or Cloudflare's injected one with its version", () => {
  assert.ok(isBeacon(BEACON));
  assert.ok(isBeacon(`${BEACON}/vce701823e78c4301a35b7e07294d87301792088814092`));
});

test("other scripts, also of the beacon's host, are not the beacon", () => {
  assert.ok(!isBeacon("https://static.cloudflareinsights.com/other.js"));
  assert.ok(!isBeacon("https://static.cloudflareinsights.com/beacon.min.jsx"));
  assert.ok(!isBeacon("https://site.example/beacon.min.js"));
  assert.ok(!isBeacon(undefined));
});
