import assert from "node:assert/strict";
import { test } from "node:test";
import { BEACON as BEACON_SCRIPT } from "../../../pages/usage/web-analytics.mjs";
import { beaconProblems } from "./beacon-check.ts";

const script = { url: BEACON_SCRIPT, method: "GET", status: 200 };
const report = { url: "https://cloudflareinsights.com/cdn-cgi/rum", method: "POST" };

test("a beacon that loaded and reported is fine", () => {
  assert.deepEqual(beaconProblems([script, report]), []);
  assert.deepEqual(
    beaconProblems([script, { ...report, url: "https://site.example/cdn-cgi/rum" }]),
    [],
  );
});

test("a beacon missing, refused or silent is a problem", () => {
  assert.deepEqual(beaconProblems([]), [
    "the Web Analytics beacon was not loaded",
    "the Web Analytics beacon did not report",
  ]);
  assert.deepEqual(beaconProblems([{ ...script, status: 403 }, report]), [
    "the Web Analytics beacon: HTTP 403",
  ]);
});
