import assert from "node:assert/strict";
import { test } from "node:test";
import { activeFeatures } from "../features/host.mjs";
import { liveWith, SKIRMISH_FEATURES } from "./play.mjs";

const ids = (features) => features.map((f) => f.id);
const active = (ui) => ids(activeFeatures(SKIRMISH_FEATURES, liveWith(ui)));

test("without the UI channel BAR's panels do not start", () => {
  assert.ok(!active(null).includes("barui"));
});

test("with the UI channel BAR's panels run beside the page's features", () => {
  assert.ok(active({}).includes("barui"));
  assert.ok(active({}).includes("orders"));
});
