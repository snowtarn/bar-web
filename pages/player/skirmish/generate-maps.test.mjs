import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshedMaps } from "./generate-maps.mjs";
import { MAP_BOXES } from "./map-startboxes.mjs";
import MAP_DATA from "./maps.json" with { type: "json" };
import { MAPS } from "./maps.mjs";
import TABLE from "./maps-table.test.json" with { type: "json" };

const box = (x1, y1, x2, y2) => ({
  poly: [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ],
});
const arrangement = (perBox) => ({
  maxPlayersPerStartbox: perBox,
  startboxes: [box(0, 0, 40, 200)],
});

test("the maps and start boxes equal the hand-written table they replace", () => {
  assert.deepEqual(MAPS, TABLE.MAPS);
  assert.deepEqual(MAP_BOXES, TABLE.MAP_BOXES);
});

test("a map takes maps-metadata's arrangements of up to four teams", () => {
  const metadata = {
    Hooked: { springName: "Hooked 1.1.1", startboxesSet: { 2: arrangement(2), 5: arrangement(1) } },
  };
  const [map] = refreshedMaps([{ key: "hooked", name: "Hooked 1.1.1" }], metadata);
  assert.deepEqual(map.startboxesSet, { 2: arrangement(2) });
});

test("a map maps-metadata lacks is refused", () => {
  assert.throws(() => refreshedMaps([{ name: "Nowhere" }], {}), /Nowhere/);
});

test("the committed data is what the generator makes of its own start boxes", () => {
  const metadata = MAP_DATA.map(({ name, startboxesSet }) => ({ springName: name, startboxesSet }));
  assert.deepEqual(refreshedMaps(MAP_DATA, metadata), MAP_DATA);
});
