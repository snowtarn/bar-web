import assert from "node:assert/strict";
import { test } from "node:test";
import { Seen } from "../../../renderer/ts/scene/dist/index.js";
import { activeFeatures } from "./host.mjs";
import { overlayOffers } from "./overlays.mjs";
import { shields, shownShields } from "./shields.mjs";

const ENEMY = 7;
const viewerSeeing = (mode) => ({ units: { team: () => 1 }, sight: { seen: () => mode } });
const up = { id: ENEMY, on: true, charge: 0.5 };
const shownIn = (mode, shield) => shownShields(viewerSeeing(mode), [shield]).length === 1;

test("a shield is shown while its unit is in sight, not on radar or as a ghost", () => {
  assert.equal(shownIn(Seen.Visible, up), true);
  for (const mode of [Seen.Radar, Seen.Ghost, Seen.Hidden]) assert.equal(shownIn(mode, up), false);
});

test("a shield that is off or empty is not shown", () => {
  assert.equal(shownIn(Seen.Visible, { ...up, on: false }), false);
  assert.equal(shownIn(Seen.Visible, { ...up, charge: 0 }), false);
});

const runsIn = (mode, gameData) =>
  activeFeatures([shields], { mode, device: "desktop", offers: overlayOffers({ gameData }) })
    .length;

test("an engine replay with LuaUI's data source draws shields, a recorded one does not", () => {
  const gameData = { query: async () => ({ shields: [] }) };
  assert.equal(runsIn("replay", gameData), 1);
  assert.equal(runsIn("replay", null), 0);
  assert.equal(runsIn("recorded", null), 0);
});

test("a phone draws them too", () => {
  assert.ok(shields.devices.includes("phone"));
});
