import assert from "node:assert/strict";
import { test } from "node:test";
import { firstFound, mapFiles } from "./map-files.mjs";

const FILES = {
  "/m/files.txt": "maps/Ground_Grass_dnts.tga\nmaps/a map.smf\n",
  "/m/maps/Ground_Grass_dnts.tga": "grass",
  "/m/maps/a%20map.smf": "smf",
};

async function fakeFetch(url) {
  const body = FILES[url];
  return {
    ok: body !== undefined,
    status: body ? 200 : 404,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  };
}

const text = (bytes) => bytes && new TextDecoder().decode(bytes);

test("map files are found in any case, by the listing", async () => {
  const read = await mapFiles("/m", fakeFetch);
  assert.equal(text(await read("MAPS/ground_grass_DNTS.tga")), "grass");
  assert.equal(text(await read("maps/a map.smf")), "smf");
  assert.equal(await read("maps/none.dds"), null);
});

test("the first reader that has a file gives it", async () => {
  const game = async (path) => (path === "a" ? new Uint8Array([1]) : null);
  const map = async (path) => (path === "b" ? new Uint8Array([2]) : null);
  const read = firstFound(game, map);
  assert.deepEqual(
    [[...(await read("a"))], [...(await read("b"))], await read("c")],
    [[1], [2], null],
  );
});
