import assert from "node:assert/strict";
import { test } from "node:test";
import { activeFeatures } from "./host.mjs";
import { metalFrom, metalSpots, writeLabel } from "./metal-spots.mjs";
import { sharedRangeSettings } from "./range-settings.mjs";

const runs = (mode, device) =>
  activeFeatures([metalSpots], { mode, device, offers: metalSpots.needs }).length === 1;

test("metal spots run in every kind of game, recorded replays too, on phones and desktops", () => {
  for (const device of ["desktop", "phone"])
    for (const mode of ["replay", "recorded", "skirmish"])
      assert.ok(runs(mode, device), `${mode} on ${device}`);
});

test("BAR's ShowMetalMap key switches the spots' values", () => {
  globalThis.location ??= { search: "" }; // the page's address, which the settings read
  const part = metalSpots.create({ mapMetal: new Promise(() => {}) });
  const settings = sharedRangeSettings();
  const before = settings.isOn("metalvalues");
  part.actions.showmetalmap();
  assert.equal(settings.isOn("metalvalues"), !before);
  part.stop();
});

test("when the engine's data fails, the spots come from the map's metal map", async () => {
  const metal = {
    size: { map: new Uint8Array(4), width: 2, height: 2 },
    maxMetal: 0.02,
    extractorRadius: 90,
  };
  const failed = Promise.reject(new Error("no data"));
  failed.catch(() => {});
  const [found, extractors] = await metalFrom({
    gameData: { spots: failed, units: failed },
    mapMetal: Promise.resolve(metal),
  });
  assert.equal(found.extractorRadius, 90);
  assert.equal(extractors, null);
  assert.equal(await metalFrom({ gameData: { spots: failed, units: failed } }), null);
});

test("a recording without the map's mapinfo.lua shows no spots", async () => {
  assert.equal(await metalFrom({ mapMetal: Promise.resolve(null) }), null);
});

// A label whose style counts the writes to it.
function countedLabel() {
  const set = (o, key, value) => {
    o[key] = value;
    o.writes++;
    return true;
  };
  const style = new Proxy({ writes: 0 }, { set });
  return { hidden: false, style };
}

test("a label is written only where its place changed", () => {
  const label = countedLabel();
  const written = {};
  const place = { hidden: false, opacity: "", transform: "translate(1px, 2px)" };
  writeLabel(label, place, written);
  writeLabel(label, place, written);
  assert.equal(label.style.writes, 2);
  writeLabel(label, { ...place, transform: "translate(3px, 2px)" }, written);
  assert.equal(label.style.writes, 3);
  assert.equal(label.style.transform, "translate(3px, 2px)");
});
