import assert from "node:assert/strict";
import { test } from "node:test";
import { MAPS } from "../skirmish/maps.mjs";
import { mapChoices, tileLine } from "./room-map-pick.mjs";

const player = (ally) => ({ kind: "player", ally });
const room = (map, members) => ({ map, members });
const choice = (choices, name) => choices.find((c) => c.name === name);

test("every map is a choice, the room's own marked", () => {
  const choices = mapChoices(room(MAPS[1].name, [player(0), player(1)]));
  assert.equal(choices.length, MAPS.length);
  assert.deepEqual(
    choices.filter((c) => c.current).map((c) => c.name),
    [MAPS[1].name],
  );
});

test("a map fits when it takes the room's teams, and any map fits one team", () => {
  const fourWays = room(MAPS[0].name, [0, 1, 2, 3].map(player));
  assert.ok(mapChoices(fourWays).some((c) => !c.fits));
  assert.ok(mapChoices(fourWays).some((c) => c.fits));
  assert.ok(mapChoices(room(MAPS[0].name, [player(0)])).every((c) => c.fits));
  assert.equal(choice(mapChoices(fourWays), MAPS[0].name).takes.length > 0, true);
});

test("a map's tile line has the most it takes and its download", () => {
  assert.equal(tileLine({ most: "8v8", mb: 67 }), "Up to 8v8 · 67 MB");
  assert.equal(tileLine({ most: null, mb: 20 }), "20 MB");
});
