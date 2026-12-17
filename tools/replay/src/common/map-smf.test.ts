import assert from "node:assert/strict";
import { test } from "node:test";
import { mapSmf } from "./map-smf.ts";

const file = (path: string, group: string) => ({ path, group });

test("the map's SMF is found past its mapinfo.lua", () => {
  const files = [file("mapinfo.lua", "map"), file("maps/x.smf", "map")];
  assert.deepEqual(mapSmf(files), file("maps/x.smf", "map"));
});

test("a list without the map has no SMF", () => {
  assert.equal(mapSmf([file("units/a.s3o", "models")]), undefined);
});
