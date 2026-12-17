import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TerrainCopy } from "../terrain/terrain-copy.ts";
import { compactBlockCopy } from "./block-copy.ts";
import { FeatureCopy } from "./feature-copies.ts";
import { BuilderCopy, FrameCopy, InterfaceReader, PieceCopy } from "./interface-reader.ts";
import { Header } from "./layout.ts";
import { EventCopy, ProjectileCopy } from "./shot-copies.ts";
import { ViewCopy } from "./view-copy.ts";

const FIXTURE = new URL(
  "../../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

function readerOf(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return new InterfaceReader(buffer, 0);
}

function compactFixture() {
  const fixture = readFileSync(FIXTURE);
  const buffer = new ArrayBuffer(64 + fixture.length);
  new Uint8Array(buffer, 64).set(fixture);
  const copy = compactBlockCopy(buffer, 64);
  assert.ok(copy);
  return { fixture: readerOf(fixture), copy: readerOf(copy), bytes: copy };
}

test("the copy holds the latest frame, read as from the engine", () => {
  const { fixture, copy } = compactFixture();
  const [a, b] = [new FrameCopy(fixture.capacity), new FrameCopy(copy.capacity)];
  fixture.readLatest(a);
  copy.readLatest(b);
  assert.deepEqual([b.frame, b.unitCount], [a.frame, a.unitCount]);
  assert.deepEqual([...b.words.subarray(0, 12)], [...a.words.subarray(0, 12)]);
});

test("the copy keeps the heightmap, the map and the tables", () => {
  const { fixture, copy } = compactFixture();
  assert.deepEqual([...copy.heights()], [...fixture.heights()]);
  assert.deepEqual(copy.mapInfo(), fixture.mapInfo());
  assert.deepEqual(copy.readUnitDefs(), fixture.readUnitDefs());
  assert.deepEqual(copy.readTeams(), fixture.readTeams());
});

test("the copy's slots hold only that frame's units", () => {
  const { copy, bytes } = compactFixture();
  assert.equal(copy.capacity, 2);
  assert.equal(new Uint32Array(bytes.buffer)[Header.blockBytes / 4], bytes.length);
});

test("the copy has no asset answer", () => {
  const { copy } = compactFixture();
  assert.deepEqual(copy.readAssetAnswer(), {
    requestSequence: 0,
    status: 0,
    byteLength: 0,
    dataOffset: 0,
  });
});

test("the copy keeps the pieces of the frame's units", () => {
  const { fixture, copy } = compactFixture();
  const [a, b] = [new PieceCopy(), new PieceCopy()];
  assert.equal(fixture.readPieces(1, a), true);
  assert.equal(copy.readPieces(1, b), true);
  assert.deepEqual([b.sequence, b.frame, b.count], [a.sequence, a.frame, a.count]);
  assert.deepEqual([...b.words.subarray(0, 12)], [...a.words.subarray(0, 12)]);
});

test("the copy keeps the weapon definitions, the projectiles in flight and the events", () => {
  const { fixture, copy } = compactFixture();
  assert.deepEqual(copy.readWeaponDefs(), fixture.readWeaponDefs());
  const [a, b] = [
    new ProjectileCopy(fixture.projectileCapacity),
    new ProjectileCopy(copy.projectileCapacity),
  ];
  assert.equal(copy.readProjectiles(b), fixture.readProjectiles(a));
  assert.equal(copy.projectileCapacity, 2);
  assert.deepEqual([...b.words.subarray(0, 32)], [...a.words.subarray(0, 32)]);
  const [x, y] = [new EventCopy(fixture.eventCapacity), new EventCopy(copy.eventCapacity)];
  assert.equal(copy.readEvents(y), fixture.readEvents(x));
  assert.deepEqual([...y.words.subarray(0, 36)], [...x.words.subarray(0, 36)]);
});

test("the copy keeps the feature definitions and the features", () => {
  const { fixture, copy } = compactFixture();
  assert.deepEqual(copy.readFeatureDefs(), fixture.readFeatureDefs());
  const read = (reader: InterfaceReader) => {
    const features = new FeatureCopy(reader.featureCapacity);
    const events = new EventCopy(reader.eventCapacity);
    reader.readEvents(events);
    reader.readFeatures(features, events);
    return features;
  };
  const [a, b] = [read(fixture), read(copy)];
  assert.deepEqual(
    [...b.changed.subarray(0, b.changedCount)],
    [...a.changed.subarray(0, a.changedCount)],
  );
  assert.deepEqual([...b.words], [...a.words]);
});

test("the copy keeps the ground record", () => {
  const { fixture, copy } = compactFixture();
  assert.ok(fixture.ground());
  assert.deepEqual(copy.ground(), fixture.ground());
});

test("the copy keeps the icon types and the frame's builders", () => {
  const { fixture, copy } = compactFixture();
  assert.deepEqual(copy.readIconTypes(), fixture.readIconTypes());
  const read = (reader: InterfaceReader) => {
    const builders = new BuilderCopy(reader.builderCapacity);
    assert.equal(reader.readBuilders(builders), true);
    return [builders.frame, ...builders.words.subarray(0, builders.count * 8)];
  };
  assert.deepEqual(read(copy), read(fixture));
});

test("the copy keeps the team states, the players, the view and the details", () => {
  const { copy } = compactFixture();
  assert.equal(copy.readTeamStates()?.teams[1]?.metal.current, 200);
  assert.deepEqual(
    copy.readPlayers()?.map((p) => p.name),
    ["red player", "watcher"],
  );
  const grid = copy.viewGrid();
  const view = new ViewCopy(copy.maxUnits, grid.width, grid.height, grid.cellSize);
  copy.readView(view);
  assert.deepEqual([view.allyTeam, view.flags[3], Array.from(view.grid)], [1, 31, [7, 12]]);
  const error = new Float32Array(3);
  assert.equal(view.radarError(1, error, 0), true);
  assert.equal(copy.readDetails()?.humanName, "Bot Lab");
});

test("the copy keeps the team statistics and the game events", () => {
  const { copy } = compactFixture();
  assert.equal(copy.readTeamStatistics()?.teams[1]?.damageDealt, 500);
  assert.equal(copy.readGameEvents(0)?.events.length, 3);
});

test("the copy keeps the sound item table", () => {
  const { fixture, copy } = compactFixture();
  assert.deepEqual(copy.readSoundItems(), fixture.readSoundItems());
  assert.equal(copy.readSoundItems()?.length, 3);
});

test("the copy keeps the terrain log: a reader of it copies the logged crater", () => {
  const { copy } = compactFixture();
  const terrain = new TerrainCopy(new Float32Array(6), 3, 2);
  assert.equal(copy.terrainWritten, 1);
  assert.equal(copy.readTerrain(terrain), true);
  assert.deepEqual([...terrain.heights], [0, 4, 0, 0, 24, 0]);
});
