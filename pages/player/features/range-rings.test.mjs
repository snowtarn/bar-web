import assert from "node:assert/strict";
import { test } from "node:test";
import { activeFeatures } from "./host.mjs";
import { rangeRings } from "./range-rings.mjs";

const runs = (mode, device) =>
  activeFeatures([rangeRings], { mode, device, offers: rangeRings.needs }).length === 1;

test("range rings run on phones as on desktops: replays, live games and skirmishes", () => {
  for (const device of ["desktop", "phone"])
    for (const mode of ["replay", "recorded", "skirmish"])
      assert.ok(runs(mode, device), `${mode} on ${device}`);
});
