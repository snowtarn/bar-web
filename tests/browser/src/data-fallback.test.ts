import assert from "node:assert/strict";
import { test } from "node:test";
import {
  foundLater,
  isOptional,
  laterAddresses,
  NOT_FOUND_LINE,
  notFoundCovered,
  withoutCovered,
} from "./data-fallback.ts";

const SOURCES = ["https://dev.example/", "https://prod.example/"];

test("a file under a source is asked of the sources after it", () => {
  assert.deepEqual(laterAddresses("https://dev.example/content/maps/m.sd7", SOURCES), [
    "https://prod.example/content/maps/m.sd7",
  ]);
  assert.deepEqual(laterAddresses("https://prod.example/content/maps/m.sd7", SOURCES), []);
  assert.deepEqual(laterAddresses("https://elsewhere.example/a", SOURCES), []);
});

test("a 404 is no problem only when a later source answered for the same file", () => {
  const answered = new Set(["https://prod.example/content/maps/m.sd7"]);
  assert.ok(foundLater("https://dev.example/content/maps/m.sd7", SOURCES, answered));
  assert.ok(!foundLater("https://dev.example/content/maps/n.sd7", SOURCES, answered));
  assert.ok(!foundLater("https://prod.example/content/maps/m.sd7", SOURCES, answered));
});

test("the console's 404 lines go only as many as the 404s a later source answered", () => {
  const lines = [NOT_FOUND_LINE, "[error] other", NOT_FOUND_LINE];
  assert.deepEqual(withoutCovered(lines, 1), ["[error] other", NOT_FOUND_LINE]);
  assert.deepEqual(withoutCovered(lines, 0), lines);
});

test("a texture preview's 404 is an answer too", () => {
  assert.equal(isOptional("https://data.example/content/preview/512/pool/f1/ea8c.gz"), true);
  assert.equal(isOptional("https://data.example/content/pool/f1/ea8c.gz"), false);
});

test("a 404 for a list of packs is an answer, for a pack it is not", () => {
  const packs = "https://data.example/content/packs";
  assert.equal(isOptional(`${packs}/${"a".repeat(32)}.json`), true);
  assert.equal(isOptional(`${packs}/${"a".repeat(64)}.pack.br`), false);
});

test("a bundle list's 404 is an answer, any other file's is not", () => {
  const list = `https://data.example/content/bundles/${"a".repeat(32)}.json`;
  assert.equal(isOptional(list), true);
  assert.equal(isOptional("https://data.example/content/packages/x.sdp"), false);
  assert.equal(notFoundCovered(list, [], new Set()), true);
  assert.equal(notFoundCovered("https://data.example/content/pool/ab/c.gz", [], new Set()), false);
});

test("a 404 line with the status's text is one too", () => {
  const withText =
    "[error] Failed to load resource: the server responded with a status of 404 (Not Found)";
  assert.deepEqual(withoutCovered([withText, "[error] other"], 1), ["[error] other"]);
});
