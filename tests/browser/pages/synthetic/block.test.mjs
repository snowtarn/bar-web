// The test-only writer must lay a block out exactly as the engine side does: it
// replays the scenario of tests/fixtures/render-interface/block-driver.cpp.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SyntheticBlock } from "./block.mjs";

const FIXTURE = new URL("../../../fixtures/render-interface/v13-block.bin", import.meta.url);

// What the renderer writes: its camera.
function writeCameraInput(block) {
  const at = block.get(0, "Header", "cameraInOffset");
  block.put(at, "CameraRecord", {
    sequence: 2,
    position: [100, 200, 300],
    target: [1, 2, 3],
    fovY: 0.75,
  });
}

const unitDef = (id, size, height, name) => ({
  id,
  flags: 3, // present, model known
  footprintX: size,
  footprintZ: size * 2,
  height,
  radius: height / 2,
  name,
  model: `${name}.s3o`,
  textures: ["arm_color.dds", "arm_other.dds"],
});

// The fixture's icon types and builder (block-driver.cpp WriteFixture).
const ICON_TYPES = [
  { flags: 1, size: 1, distance: 1, name: "default", bitmap: "bitmaps/defaultradardot.png" },
  { flags: 3, size: 1.25, distance: 1, name: "armpw", bitmap: "icons/bot_t1.png" },
];
const BUILDER = {
  builderId: 1,
  action: 2, // repair
  targetType: 1, // a unit
  team: 1,
  nanoPieces: [3, 5],
  targetId: 3,
  target: [24, 2, 3],
  targetRadius: 12,
};

const MAP = {
  flags: 1,
  minHeight: -10,
  maxHeight: 50,
  waterSurfaceColour: [0.25, 0.5, 0.75],
  waterPlaneColour: [0, 0, 0.5],
  name: "Test Map 1.0",
  fileName: "maps/test.smf",
};

// A piece as a script leaves it, as block-driver.cpp's Piece().
const piece = (translation, rotation, visible = true) => ({ translation, rotation, visible });

// The fixture's pieces, as block-driver.cpp's WriteFixturePieces writes them.
function writePieces(block) {
  block.addPieces(1, 12, 3, 7);
  block.addPieces(3, 40, 2, 7);
  block.writePieces(1, 7, [
    { piece: 0, ...piece([1, 2, 3], [0, 0, 0]) },
    { piece: 1, ...piece([0, 4, 0], [0, 1.5707964, 0]) },
    { piece: 2, ...piece([0, 0, -2.5], [3.1415927, 0, 0], false) },
  ]);
  block.writePieces(3, 7, [{ piece: 1, ...piece([0, 1, 0], [0, 0, 0.5]) }]);
  block.writePieces(1, 8, [{ piece: 1, ...piece([0, 4, 0], [0.25, -1, 0]) }]);
  block.removePieces(3);
}

const weaponDef = (id, kind, colour, areaOfEffect, name) => ({
  id,
  kind,
  colour,
  size: 2.5,
  thickness: 1.5,
  areaOfEffect,
  range: 600,
  name,
});

// A projectile's first keyframe, as block-driver.cpp's Shot().
const shot = (id, kind, weapon, frame, position, velocity, acceleration) => ({
  frame,
  id,
  kind,
  team: 1,
  weapon,
  position,
  velocity,
  acceleration,
  owner: 3,
  createdFrame: frame,
});

const event = (frame, type, kind, weapon, position, vector, radius, unit, duration) => ({
  frame,
  type,
  kind,
  weapon,
  position,
  vector,
  radius,
  unit,
  team: unit === 0xffffffff ? 0xff : 1,
  duration,
});

// The fixture's shots, as block-driver.cpp's WriteFixtureShots7 and 8.
function writeShots7(block) {
  block.addProjectile(shot(21, 1, 0, 7, [8, 20, 8], [2, 1.5, 0], [0, -0.1, 0]));
  block.addProjectile(shot(22, 5, 1, 7, [16, 10, 0], [0, 0, 3], [0, 0, 0]));
  block.addProjectile(shot(23, 3, 1, 7, [0, 5, 0], [4, 0, 4], [0, 0, 0]));
  block.endProjectiles();
  block.publishEvents([event(7, 2, 1, 0, [8, 20, 8], [2, 1.5, 0], 0, 3, 0)]);
}

function writeShots8(block) {
  block.updateProjectile(1, shot(22, 5, 1, 8, [17, 10, 3], [1, 0, 3], [0.5, 0, 0]));
  block.removeProjectile(2);
  block.endProjectiles();
  block.publishEvents([
    event(8, 1, 3, 1, [4, 5, 4], [0, 0, 0], 24, 3, 0),
    event(8, 3, 10, 0xffff, [0, 10, 0], [16, 0, 8], 1.5, 1, 3),
    { ...event(8, 5, 1, 2, [4, 5, 4], [0, 0, 0], 2.5, 1, 0), flags: 1 }, // a Sound event
  ]);
}

// The fixture's features, as block-driver.cpp's WriteFixtureFeatureDefs and WriteFixture*Features.
const FEATURE_DEFS = [
  {
    id: 1,
    flags: 3, // present, model known
    footprintX: 32,
    footprintZ: 32,
    height: 12,
    radius: 20,
    name: "armpw_dead",
    model: "armpw_dead.s3o",
    textures: ["arm_wreck_color.dds", "arm_wreck_other.dds"],
  },
  {
    id: 2,
    flags: 5,
    footprintX: 16,
    footprintZ: 16,
    height: 0,
    radius: 0,
    treeType: 3,
    name: "treetype3",
  },
];
// Slope(a) in block-driver.cpp: a turn by a about z, quantised as the engine side does.
const SLOPE_QUARTER = [0, 0, 4085, 32511]; // Slope(0.25)
const SLOPE_HALF = [0, 0, 8107, 31748]; // Slope(0.5)

function writeInitialFeatures(block) {
  block.writeFeature(2, { frame: 0, def: 2, team: 2, position: [16, 30, 0], heading: 0 });
  block.endFeatures();
}

function writeFeatures7(block) {
  const created = block.writeFeature(0, {
    frame: 7,
    def: 1,
    team: 1,
    position: [8, 20, 8],
    packed: SLOPE_QUARTER,
  });
  block.endFeatures();
  block.publishEvents([created]);
}

function writeFeatures8(block) {
  const removed = block.removeFeature(0, 8);
  const created = block.writeFeature(3, {
    frame: 8,
    def: 1,
    team: 0,
    position: [0, -10, 8],
    heading: -1,
  });
  block.endFeatures();
  block.publishEvents([removed, created]);
}

const LIGHTING = {
  sunDirection: [0, 0.6, 0.8],
  specularExponent: 100,
  modelAmbient: [0.4, 0.4, 0.5],
  modelDiffuse: [0.7, 0.7, 0.6],
  modelSpecular: [0.5, 0.5, 0.5],
};

// The fixture's ground (block-driver.cpp Ground).
const GROUND = {
  diffuseAlpha: true,
  splatScales: [0.016, 0.016, 0.004, 0.006],
  splatMults: [1.4, 0.6, 0.6, 0.5],
  ambient: [0.5, 0.5, 0.5],
  diffuse: [1, 0.75, 0.5],
  specular: [0.25, 0, 0],
  detailTex: "maps/detail.bmp",
  splatDistrTex: "maps/splat_distribution.dds",
  splatDetailNormalTex: ["maps/cliff_dnts.tga", "", "", "maps/sand_dnts.tga"],
  blendNormalsTex: "maps/normals.dds",
  specularTex: "maps/specular.dds",
};

// The fixture's water (block-driver.cpp Water).
const WATER = {
  absorb: [0.03, 0.02, 0.009],
  baseColour: [0.05, 0.7, 0.6],
  minColour: [0, 0.01, 0.01],
  surfaceAlpha: 0.1,
  ambientFactor: 1,
  specularColour: [0.5, 0.5, 0.5],
  specularFactor: 1.4,
  specularPower: 40,
  fresnelMin: 0.08,
  fresnelMax: 1.6,
  fresnelPower: 8,
};

// The fixture's team states, players, view and details (block-driver.cpp WriteTeamsAndDetails).
function teamState(metal, dead = false) {
  const values = (base) =>
    Object.fromEntries(
      ["current", "storage", "pull", "income", "expense", "share", "excess"].map((k, i) => [
        k,
        base + i,
      ]),
    );
  return { dead, unitCount: 12, metal: values(metal), energy: values(10 * metal) };
}

const player = (id, team, flags, name, cpuUsage) => ({
  id,
  team,
  flags,
  cpuUsage,
  ping: 120,
  rank: 3,
  country: "SE",
  name,
});

function writeTeamsAndDetails(block) {
  block.publishTeamStates(8, [teamState(100), teamState(200, true)]);
  block.publishPlayers([player(0, 0, 4 | 8, "red player", 0.25), player(1, 1, 2, "watcher", 0.5)]);
  block.writeViewRequest(2, 1);
  block.publishView(
    { allyTeam: 1, sinceFrame: 8, requestSequence: 2 },
    {
      frame: 8,
      flags: { 1: 2 | 4, 3: 1 | 2 | 4 | 8 | 16 },
      grid: [1 | 2 | 4, 4 | 8],
      radar: [{ id: 1, error: [6, 0.5, -3] }],
    },
  );
  block.writeDetailsRequest(4, 1);
  block.publishDetails({
    requestSequence: 4,
    unitId: 1,
    frame: 8,
    status: 1,
    unitDefId: 2,
    team: 0,
    flags: 8 | 16,
    health: 1500,
    maxHealth: 2000,
    experience: 0.5,
    buildProgress: 1,
    paralyzeDamage: 0,
    resources: [0, 2.5, 0, 30],
    buildeeId: 1,
    buildeeDefId: 1,
    buildeeProgress: 0.25,
    commandCount: 3,
    commands: [
      { id: -1, options: 0, params: [] },
      { id: -1, options: 0, params: [] },
      { id: 10, options: 32, params: [100, 20, 300] },
    ],
    rallyCount: 1,
    rally: [{ id: 10, options: 0, params: [400, 30, 500] }],
    humanName: "Bot Lab",
    tooltip: "Produces Tech 1 Bots",
    buildPic: "unitpics/ARMLAB.DDS",
  });
  block.writeOrdersRequest(2, [1, 3]);
  const move = (unit, i) => ({ id: 10, options: 0, params: [unit, i, 0] });
  block.publishOrders({
    requestSequence: 2,
    frame: 8,
    units: [
      {
        unitId: 1,
        commands: [0, 1, 2].map((i) => move(1, i)),
        commandCount: 3,
        rally: [3, 4].map((i) => move(1, i)),
        rallyCount: 2,
      },
      { unitId: 3 },
    ],
  });
}

const NO_UNIT = 0xffffffff;

// The fixture's team statistics and game events (block-driver.cpp WriteStatisticsAndEvents).
const statistics = (scale) => ({
  metalUsed: 10 * scale,
  energyProduced: 100 * scale,
  damageDealt: 250 * scale,
  damageReceived: 125 * scale,
  unitsProduced: Math.trunc(4 * scale),
  unitsKilled: Math.trunc(scale),
});

function writeStatisticsAndEvents(block) {
  block.publishTeamStatistics(8, [statistics(1), statistics(2)]);
  block.appendGameEvents([
    { frame: 8, kind: 2, team: 1, allyTeam: 1, def: 2, unitId: 3 },
    { frame: 8, kind: 5, team: 0, allyTeam: 0, def: 0, unitId: NO_UNIT },
    { frame: 8, kind: 6, team: 255, allyTeam: 0, def: 0, unitId: NO_UNIT },
  ]);
}

// The fixture's sound items (block-driver.cpp WriteFixtureSounds).
const SOUND_ITEMS = [
  {
    gain: 0.36,
    gainMod: 0.06,
    pitch: 1,
    pitchMod: 0.17,
    rolloff: 1.4,
    maxDist: 0,
    priority: 0,
    maxConcurrent: 7,
    in3d: true,
    name: "flashemg",
    file: "sounds/weapons/flashemg.wav",
  },
  {
    gain: 1,
    gainMod: 0,
    pitch: 1,
    pitchMod: 0,
    rolloff: 1,
    maxDist: 3000,
    priority: 1,
    maxConcurrent: 16,
    in3d: false,
    name: "xplomed2",
    file: "sounds/weapons/xplomed2.wav",
  },
];

test("writes the same bytes as the engine side's writer", () => {
  const fixture = readFileSync(FIXTURE);
  const buffer = new ArrayBuffer(fixture.length);
  const dims = {
    maxUnits: 4,
    width: 3,
    height: 2,
    squareSize: 8,
    unitDefCount: 3,
    teamCount: 2,
    pieceCapacity: 8,
    weaponDefCount: 3,
    projectileCapacity: 4,
    eventCapacity: 8,
    featureDefCount: 3,
    featureCapacity: 4,
    iconTypeCount: 2,
    builderCapacity: 2,
    playerCount: 2,
    gridWidth: 2,
    gridHeight: 1,
    gridCellSize: 64,
    statisticsHistoryFrames: 450,
    gameEventCapacity: 4,
    soundItemCount: 3,
    terrainChangeCapacity: 4,
  };
  const block = new SyntheticBlock(buffer, 0, dims);
  block.publishFeatureDefs(FEATURE_DEFS);
  writeInitialFeatures(block);
  block.publishWeaponDefs([
    weaponDef(0, 1, 0xff20c0ff, 48, "armham_cannon"),
    {
      ...weaponDef(1, 5, 0xff4080ff, 24, "armrock_missile"),
      nuclear: true,
      model: "cormissile.s3o",
    },
    { ...weaponDef(2, 1, 0xffffffff, 64, "armbanth_banthfootstep"), harmless: true },
  ]);
  block.publishIconTypes(ICON_TYPES);
  block.publishUnitDefs([
    { ...unitDef(1, 16, 20, "armpw"), iconType: 1, techLevel: 1 },
    { ...unitDef(2, 48, 40, "armlab"), iconType: 0, techLevel: 2, commander: true },
  ]);
  block.publishTeams([
    { id: 0, allyTeam: 0, colour: 0xff0000ff, flags: 1, name: "red player" },
    { id: 1, allyTeam: 1, colour: 0xffff0000, flags: 5, name: "blue player" },
  ]);
  block.publishMap([-10, 10, 20, 30, 40, 50], MAP, LIGHTING, GROUND, WATER);
  block.nextFrame(7);
  writeShots7(block);
  writeFeatures7(block);
  block.publishFrame(
    7,
    [
      {
        id: 1,
        def: 12,
        team: 0,
        flags: 1 | 4,
        x: 8,
        y: 10,
        z: 16,
        heading: 0.5,
        health: 0.125,
        built: 0.25,
      },
      { id: 3, def: 40, team: 1, flags: 0, x: 24, y: 5, z: 0, packed: SLOPE_HALF, health: 0.75 },
    ],
    { records: 0, units: 0 },
    3,
  );
  block.nextFrame(8);
  writeShots8(block);
  writeFeatures8(block);
  block.publishBuilders(8, [BUILDER]);
  block.publishFrame(
    8,
    [
      {
        id: 1,
        def: 12,
        team: 0,
        flags: 4,
        x: 12,
        y: 11,
        z: 16,
        heading: 0.75,
        health: 0.25,
        built: 0.5,
      },
      { id: 3, def: 40, team: 1, flags: 2, x: 24, y: 5, z: 0, packed: SLOPE_HALF, health: 0 },
    ],
    { records: 1, units: 2 },
    2,
  );
  writeCameraInput(block);
  block.echoCamera(8);
  block.publishPlaybackStatus({
    frame: 8,
    speedFactor: 2,
    wantedSpeed: 2,
    paused: false,
    requestSequence: 0,
  });
  block.publishAssetResponse({ requestSequence: 4, status: 1, byteLength: 12, dataOffset: -4096 });
  writePieces(block);
  writeTeamsAndDetails(block);
  writeStatisticsAndEvents(block);
  block.publishSoundItems(SOUND_ITEMS);
  block.publishTerrain(8, [{ x1: 1, z1: 0, x2: 1, z2: 1 }], [-10, 4, 20, 30, 24, 50]);
  assert.deepEqual(Buffer.from(buffer), fixture);
});
