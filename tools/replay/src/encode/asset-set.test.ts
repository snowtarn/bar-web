import assert from "node:assert/strict";
import { test } from "node:test";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { groundPaths, mapPaths } from "./asset-set.ts";

const MAP_INFO = 1024;
const GROUND = 2048;
const TABLES = 3072; // the unit definition and icon tables: empty

// A block with only what groundPaths reads: the map's file name and the ground textures' names.
function block(mapFile: string, ground: string[]): Uint8Array {
  const bytes = new Uint8Array(4096);
  const view = new DataView(bytes.buffer);
  const put = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at);
  view.setUint32(HeaderField.mapInfoOffset, MAP_INFO, true);
  view.setUint32(HeaderField.groundOffset, GROUND, true);
  view.setUint32(HeaderField.unitDefsOffset, TABLES, true);
  view.setUint32(HeaderField.iconTypesOffset, TABLES, true);
  put(MAP_INFO + 128, mapFile);
  for (const [i, name] of ground.entries()) put(GROUND + 128 * (i + 1), name);
  return bytes;
}

test("the ground paths are the map's file, then its ground textures", () => {
  const paths = groundPaths(
    block("maps/x.smf", ["maps/detail.dds", "maps/normals.dds"]),
    new Map(),
  );
  assert.deepEqual(paths, ["maps/x.smf", "maps/detail.dds", "maps/normals.dds"]);
});

test("the map group is the map's file and its mapinfo.lua", () => {
  assert.deepEqual(mapPaths("maps/x.smf"), ["maps/x.smf", "mapinfo.lua"]);
});
