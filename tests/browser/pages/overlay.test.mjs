import assert from "node:assert/strict";
import { test } from "node:test";
import { withOverlay } from "./overlay.mjs";

const FILES = {
  "/overlay/files.txt": "objects3d/Units/tank.s3o\n",
  "/overlay/objects3d/Units/tank.s3o": "new tank",
};
const serve = async (url) => new Response(FILES[url]);
const game = async (path) => `game's ${path}`;

test("a file of the overlay is read in place of the game's, whatever its case", async () => {
  const { read, used } = await withOverlay("/overlay", game, serve);
  assert.equal(new TextDecoder().decode(await read("objects3d/units/TANK.s3o")), "new tank");
  assert.deepEqual([...used], ["objects3d/units/tank.s3o"]);
});

test("a file the overlay lacks is the game's", async () => {
  const { read, used } = await withOverlay("/overlay", game, serve);
  assert.equal(await read("objects3d/units/ship.s3o"), "game's objects3d/units/ship.s3o");
  assert.equal(used.size, 0);
});
