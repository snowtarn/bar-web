import assert from "node:assert/strict";
import { test } from "node:test";
import { InterfaceReader } from "../../../scene/dist/reader/interface-reader.js";
import { coarseGrid, heightsOf, mapHeights } from "../format/heights.ts";
import { openLocal } from "../testing/local-player.ts";
import { QUANTISED, recording } from "../testing/recording.ts";
import type { TerrainPatch } from "../tracks/terrain-track.ts";
import type { StreamPlayer } from "./stream-player.ts";

// The fixture's 3 x 2 heightmap from its coarse file (the middle column between the samples)
// and from its full file.
const COARSE = [...mapHeights(coarseGrid(QUANTISED))];
const FULL = [...heightsOf(QUANTISED)];

// A crater at frame 105: the middle column lowered to -5.
const crater = (n: number): TerrainPatch[] =>
  n === 105
    ? [{ x1: 1, z1: 0, x2: 1, z2: 1, heights: new Uint32Array(Float32Array.of(-5, -5).buffer) }]
    : [];
const CRATERED = FULL.map((h, i) => (i % 3 === 1 ? -5 : h));

const withHeightFiles = () => recording(12, 4, undefined, undefined, crater, { heightFiles: true });
const later = () => new Promise((resolve) => setTimeout(resolve, 2));

function ground(player: StreamPlayer): number[] {
  return [...new InterfaceReader(player.buffer, 0).terrainCopy().heights];
}

const groundIs = (player: StreamPlayer, heights: number[]) =>
  ground(player).every((h, i) => h === heights[i]);

// Ticks, 0.1 s of the clock apart, until `until` holds.
async function tickUntil(player: StreamPlayer, until: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !until(); i++) {
    player.tick(i * 100);
    await later();
  }
  assert.ok(until(), "the player did not get there");
}

// Opened as the watch page opens it: the full heights only after the first picture.
const openAsPage = () => openLocal(withHeightFiles(), { aheadAfterPicture: true });

test("the first picture is drawn over the coarse heights", async () => {
  const player = await openAsPage();
  await player.start(0);
  assert.notDeepEqual(COARSE, FULL);
  assert.deepEqual(ground(player), COARSE);
});

test("after the first picture the block takes the full heights and logs the whole map", async () => {
  const player = await openAsPage();
  await player.start(0);
  const reader = new InterfaceReader(player.buffer, 0);
  const copy = reader.terrainCopy();
  player.firstPictureDrawn();
  await tickUntil(player, () => groundIs(player, FULL));
  assert.equal(reader.readTerrain(copy), true);
  assert.deepEqual([...copy.heights], FULL);
  assert.deepEqual(copy.since(0), [{ x1: 0, z1: 0, x2: 2, z2: 1 }]);
});

test("the full heights keep the ground's changes up to the frame drawn", async () => {
  const player = await openAsPage();
  await player.start(0);
  await tickUntil(player, () => player.frame >= 106);
  player.firstPictureDrawn();
  await tickUntil(player, () => groundIs(player, CRATERED));
});

test("frames decoded before the full heights and drawn after take their changes over them", async () => {
  const player = await openAsPage();
  await player.start(0);
  await tickUntil(player, () => player.stats.queued >= 8);
  assert.ok(player.frame < 105); // the crater's frame is waiting
  player.firstPictureDrawn();
  await tickUntil(player, () => groundIs(player, FULL));
  await tickUntil(player, () => player.frame >= 106);
  assert.deepEqual(ground(player), CRATERED);
});

test("the full heights arriving after a seek keep the ground at the seek's target", async () => {
  const player = await openAsPage();
  await player.seek(110, 0);
  player.firstPictureDrawn();
  await tickUntil(player, () => groundIs(player, CRATERED));
  await player.seek(102, 0);
  assert.deepEqual(ground(player), FULL);
});

test("a seek right after the first picture takes the full heights with its ground", async () => {
  const player = await openAsPage();
  await player.start(0);
  player.firstPictureDrawn();
  await player.seek(110, 0);
  await tickUntil(player, () => groundIs(player, CRATERED));
});

test("a recording whose header holds the heights plays as before", async () => {
  const source = recording(12, 4, undefined, undefined, crater);
  (await source.manifest()).formatVersion = 5;
  const player = await openLocal(source);
  await player.seek(110, 0);
  assert.deepEqual(ground(player), [-10, -5, 20, 30, -5, 50]);
});
