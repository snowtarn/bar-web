import assert from "node:assert/strict";
import { test } from "node:test";
import { picturesByMap } from "./list-maps.mjs";

const shrinkByName = (picture) => `small ${picture}`;

test("each map's picture is loaded once, for every row on it", async () => {
  const asked = [];
  const pictureOf = picturesByMap(async (map) => {
    asked.push(map);
    return map;
  }, shrinkByName);
  const pictures = await Promise.all(["Altair", "Altair", "Tundra"].map(pictureOf));
  assert.deepEqual(pictures, ["small Altair", "small Altair", "small Tundra"]);
  assert.deepEqual(asked, ["Altair", "Tundra"]);
});

test("a map without a picture, or whose loading failed, has none", async () => {
  const pictureOf = picturesByMap(async (map) => {
    if (map === "Broken") throw new Error("offline");
    return null;
  }, shrinkByName);
  assert.equal(await pictureOf("Broken"), null);
  assert.equal(await pictureOf("Unknown"), null);
});
