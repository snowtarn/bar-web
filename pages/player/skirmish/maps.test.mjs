import assert from "node:assert/strict";
import { test } from "node:test";
import { MAP_BOXES, takesTeams } from "./map-startboxes.mjs";
import { loadingPicture, MAPS, mapLabel, mapSlug, thumbAddress, thumbAddresses } from "./maps.mjs";

test("a map's slug is its name's lower-case words joined by dashes", () => {
  assert.equal(mapSlug("Supreme Isthmus v2.1"), "supreme-isthmus-v2-1");
  assert.equal(mapSlug("Pinewood_Derby_V1"), "pinewood-derby-v1");
});

test("a thumbnail is named by the map's name under the thumbnails folder", () => {
  const map = MAPS.find((m) => m.name === "Avalanche 3.4");
  assert.equal(
    thumbAddress("https://d.example/replays/thumbs/", map),
    "https://d.example/replays/thumbs/avalanche-3-4.jpg",
  );
});

test("the maps have distinct keys and names, and are listed by size", () => {
  assert.equal(new Set(MAPS.map((m) => m.key)).size, MAPS.length);
  assert.equal(new Set(MAPS.map((m) => m.name)).size, MAPS.length);
  assert.deepEqual(
    MAPS.map((m) => m.mb),
    MAPS.map((m) => m.mb).sort((a, b) => a - b),
  );
});

test("every map has start boxes for a 1v1", () => {
  for (const { name } of MAPS) assert.ok(MAP_BOXES[name]?.[2], name);
});

test("a map is labelled 8v8 when its two boxes take eight players each", () => {
  for (const { name, label } of MAPS)
    assert.equal(label.endsWith(" (8v8)"), takesTeams(name, [8, 8]), name);
});

test("the loading screen shows the map's thumbnail: the setup's, or a network game's battle's", () => {
  const thumbs = "https://data.example/replays/thumbs/";
  const setup = { map: { name: "Hooked 1.1.1" } };
  assert.deepEqual(loadingPicture(thumbs, { setup }), [`${thumbs}hooked-1-1-1.jpg`]);
  const net = { online: { game: { battle: { map: "Red Comet Remake 1.8" } } } };
  assert.deepEqual(loadingPicture(thumbs, { net }), [`${thumbs}red-comet-remake-1-8.jpg`]);
  assert.equal(loadingPicture(thumbs, {}), null, "no map known yet");
  assert.equal(loadingPicture(undefined, { setup }), null, "no thumbnails on the page");
});

test("a map's thumbnail is tried on each data source in order: dev's own host, then production's", () => {
  const folders = ["https://dev.example/replays/thumbs/", "https://prod.example/replays/thumbs/"];
  assert.deepEqual(thumbAddresses(folders, { name: "Hooked 1.1.1" }), [
    "https://dev.example/replays/thumbs/hooked-1-1-1.jpg",
    "https://prod.example/replays/thumbs/hooked-1-1-1.jpg",
  ]);
});

test("a listed map goes by its label, another by the fallback", () => {
  assert.equal(mapLabel("Pinewood_Derby_V1"), "Pinewood Derby");
  assert.equal(mapLabel("Some_Map"), "Some_Map");
  assert.equal(mapLabel("Some_Map", "Some Map"), "Some Map");
});
