import assert from "node:assert/strict";
import { test } from "node:test";
import { ARCHIVE_MTIME, packageCache, STAND_IN_CHECKSUM } from "./archive-cache.mjs";

const cache = packageCache({ sdpName: "g.sdp", modinfo: 'return { name = "Game" }\n' });

test("a package cache names the game in the page's packages directory, with a fixed time", () => {
  assert.match(cache, /name = "g\.sdp",\n\t\t\tpath = "\/write\/packages\/",/);
  assert.match(cache, new RegExp(`modified = "${ARCHIVE_MTIME}",`));
  assert.match(cache, new RegExp(`checksum = "${STAND_IN_CHECKSUM}",`));
});

test("a package cache carries the game's own modinfo as its archive data", () => {
  assert.match(cache, /archivedata = \(function\(\)\nreturn \{ name = "Game" \}\nend\)\(\),/);
});

test("a package cache counts its one archive", () => {
  assert.match(cache, /archives = \{ {2}-- count = 1\n/);
});
