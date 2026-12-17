import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceInfo } from "./device-info.mjs";

test("the device: what the browser gives, and the profile with its reasons", () => {
  const env = {
    navigator: { userAgent: "UA", hardwareConcurrency: 8, deviceMemory: 2 },
    screen: { width: 592, height: 280 },
    innerWidth: 592,
    innerHeight: 280,
    devicePixelRatio: 3,
    performance: {},
    crossOriginIsolated: false,
  };
  const profile = { name: "low", by: "hints", why: ["2 GB of memory"] };
  const d = deviceInfo(env, profile, 12_000_000);
  assert.equal(d.screen, "592×280");
  assert.equal(d.profile, "low (2 GB of memory)");
  assert.equal(d.heap, null); // not Chromium
  assert.equal(d.network, null);
  assert.equal(d.workerHeap, 12_000_000);
});
