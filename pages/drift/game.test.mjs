import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { newestName, openGame } from "./game.mjs";

const TEXT = "gl.Rect()";
const MD5 = createHash("md5").update(TEXT).digest();
const VERSIONS = "byar:test,aa,,Beyond All Reason test-2\n";

function sdp(name) {
  return Buffer.concat([Buffer.from([name.length]), Buffer.from(name), MD5, Buffer.alloc(8)]);
}

// A repository with one package of one file, whose pool file holds `pooled`.
const repository = (pooled) => async (path) =>
  gzipSync(path.startsWith("packages/") ? sdp("LuaUI/A.lua") : pooled);

test("the newest game is the test tag's", () => {
  assert.equal(newestName(VERSIONS), "Beyond All Reason test-2");
});

test("a game's files are read by lower-case path", async () => {
  const game = await openGame(repository(TEXT), VERSIONS, "Beyond All Reason test-2");
  assert.equal(await game.text("luaui/a.lua"), TEXT);
});

test("a pool file that is not what the package names is refused", async () => {
  const game = await openGame(repository("other"), VERSIONS, "Beyond All Reason test-2");
  await assert.rejects(game.text("luaui/a.lua"), /damaged/);
});
