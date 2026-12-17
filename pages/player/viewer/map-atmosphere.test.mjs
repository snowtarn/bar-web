import assert from "node:assert/strict";
import { test } from "node:test";
import { fogColourOf } from "./map-atmosphere.mjs";

test("the fog colour of the atmosphere table, in any layout", () => {
  assert.deepEqual(
    fogColourOf("atmosphere = { fogColor = {0.8, 0.6, 0.5}, fogEnd = 1 }"),
    [0.8, 0.6, 0.5],
  );
  assert.deepEqual(
    fogColourOf("atmosphere = {\n\tfogcolor = { 0.5, 0.85, 0.99 \n},\n}"),
    [0.5, 0.85, 0.99],
  );
});

test("a commented-out colour is not the map's", () => {
  assert.equal(fogColourOf("-- fogColor = {1, 0, 0}\natmosphere = {}"), null);
});

test("no colour, a broken one or no file gives none", () => {
  assert.equal(fogColourOf("atmosphere = {}"), null);
  assert.equal(fogColourOf("fogColor = {0.5, 2, 0.1}"), null);
  assert.equal(fogColourOf("fogColor = {0.5, 0.1}"), null);
  assert.equal(fogColourOf(null), null);
});
