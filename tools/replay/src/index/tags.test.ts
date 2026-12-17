import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TAGS, mapTag, parseTags, sizeTag, slugOf, tagged, tagOf, tagsOf } from "./tags.ts";

const DUEL = [["Alice"], ["Bob"]];

test("a tag is a lower-case slug", () => {
  assert.equal(slugOf("  Fight Night! "), "fight-night");
  assert.equal(slugOf("Knock_out"), "knock-out");
  assert.equal(slugOf("***"), "");
  assert.equal(slugOf("x".repeat(40)).length, 32);
});

test("manual tags come comma-separated, each once, at most eight", () => {
  assert.deepEqual(parseTags("fight-night, Knockout,,fight night"), ["fight-night", "knockout"]);
  assert.deepEqual(parseTags(""), []);
  const many = Array.from({ length: 12 }, (_, i) => `t${i}`).join(",");
  assert.equal(parseTags(many).length, MAX_TAGS);
});

test("a system tag keeps its prefix, its name a slug", () => {
  assert.equal(tagOf(" System:Keep "), "system:keep");
  assert.equal(tagOf("system:keep forever"), "system:keep-forever");
  assert.equal(tagOf("system:"), "");
  assert.equal(tagOf("not:system"), "not-system");
  assert.deepEqual(parseTags("fight-night, system:keep"), ["fight-night", "system:keep"]);
});

test("a system tag is never listed", () => {
  assert.deepEqual(tagsOf({ map: "Isle 1.2", teams: DUEL }, ["system:keep", "finals"]), [
    "finals",
    "1v1",
    "isle",
  ]);
});

test("a map's tag leaves out its version", () => {
  assert.equal(mapTag("Isidis crack 1.1"), "isidis-crack");
  assert.equal(mapTag("Supreme Isthmus v2.1"), "supreme-isthmus");
  assert.equal(mapTag("Glitters V3"), "glitters");
  assert.equal(mapTag("Tempest 2"), "tempest-2");
});

test("a size's tag is the rotation's class", () => {
  assert.equal(sizeTag(DUEL), "1v1");
  assert.equal(
    sizeTag([
      ["a", "b"],
      ["c", "d"],
    ]),
    "small",
  );
  assert.equal(sizeTag([["a", "b", "c", "d", "e"], ["f"]]), "large");
  assert.equal(sizeTag([]), "");
});

test("manual tags first, then the size and the map", () => {
  const entry = { map: "Isidis crack 1.1", teams: DUEL };
  assert.deepEqual(tagsOf(entry, ["knockout"]), ["knockout", "1v1", "isidis-crack"]);
  assert.deepEqual(tagsOf(entry), ["1v1", "isidis-crack"]);
});

test("a manual tag that names a player is left out", () => {
  const entry = { map: "Glade", teams: [["Fight Night"], ["Bob"]] };
  assert.deepEqual(tagsOf(entry, ["fight-night", "bob", "finals"]), ["finals", "1v1", "glade"]);
});

test("an entry tagged keeps its fields", () => {
  const entry = { id: "a", map: "Glade", teams: DUEL };
  assert.deepEqual(tagged(entry, ["finals"]), { ...entry, tags: ["finals", "1v1", "glade"] });
});
