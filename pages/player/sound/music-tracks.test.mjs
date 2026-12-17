import assert from "node:assert/strict";
import { test } from "node:test";
import { musicTracks } from "./music-tracks.mjs";

test("the tracks are sorted by their folder's kind", () => {
  const tracks = musicTracks([
    "music/original/peace/B.ogg",
    "music/original/peace/A.ogg",
    "music/original/warhigh/C.ogg",
  ]);
  assert.deepEqual(tracks.peace, ["music/original/peace/A.ogg", "music/original/peace/B.ogg"]);
  assert.deepEqual(tracks.warhigh, ["music/original/warhigh/C.ogg"]);
  assert.deepEqual(tracks.interludes, []);
});

test("event folders, other files and other folders are left out", () => {
  const tracks = musicTracks([
    "music/original/events/xmas/peace/X.ogg",
    "music/original/credits.txt",
    "music/original/menu/M.ogg",
    "units/armcom.lua",
  ]);
  assert.ok(Object.values(tracks).every((list) => list.length === 0));
});
