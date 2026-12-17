// Drives renderer v0 from a synthetic block: rolling hills with water in the
// valleys, a generated map texture, four teams of units of three sizes driving
// in circles at 30 simulation frames per second, the tanks' turrets turning
// (their pieces), the camera echoed back and playback and
// asset requests answered as the engine side would. Two of the three unit
// definitions have hand-made models (assets.mjs); the third has none,
// so its units stay boxes. Runs the same checks as the replay viewer, and
// checks that a turret's pixels move while its hull's stay (piece-check.mjs)
// and that a projectile and an explosion are drawn where
// the interface puts them (shot-check.mjs), and that a tilted unit, a unit
// under construction, a health bar and features are drawn as the interface
// says (field-check.mjs), and that far tanks are drawn as their icon and a
// builder's nano stream runs to its target (far-check.mjs). The shared
// interface runs on it as on the engine viewer, without the HUD (whose minimap
// would be drawn into the pictures checked): its playback controls, a seek
// forward (frames published at the speed asked for, up to the engine's 20) and
// back, and graphs from the team states published once a second.

import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { mountEngineUi } from "../../../../pages/player/viewer/engine-ui.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import { iconAssets, modelAssets } from "../../../../pages/player/viewer/model-assets.mjs";
import { viewerOptions } from "../../../../pages/player/viewer/options.mjs";
import { decodeBc1 } from "../../../../renderer/ts/assets/dist/index.js";
import { InterfaceReader, TREE_SHAPE } from "../../../../renderer/ts/scene/dist/index.js";
import { checkInterface, interfaceControls } from "../viewer/interface-check.mjs";
import { testOptions } from "../viewer/options.mjs";
import { checkAndMeasure } from "../viewer/session.mjs";
import { syntheticFiles } from "./assets.mjs";
import { SyntheticBlock } from "./block.mjs";
import { checkFar } from "./far-check.mjs";
import { checkBattlefield } from "./field-check.mjs";
import { checkPartMoves } from "./piece-check.mjs";
import { checkShotsDrawn } from "./shot-check.mjs";
import { checkView } from "./view-check.mjs";

const SIZE = 257; // heightmap vertices per side
const SQUARE = 8;
const UNITS = 96;
const TEAMS = 4;
const GRID_CELL = 64; // elmos per line-of-sight cell
const GRID_CELLS = ((SIZE - 1) * SQUARE) / GRID_CELL;
const FRAME_MS = 1000 / 30;
const MAX_SPEED = 20; // the engine's maximum speed in BAR's replays
const LAST_FRAME = 30 * 600; // the interface's end of the "replay": ten minutes
const TEXTURE = 256;
const BLOCK_AT = 256; // where the block starts in the shared buffer
const ASSETS_AT = 1 << 23; // where answered files are put, outside the block
const ASSET_OK = 1;
const ASSET_NOT_FOUND = 2;

// Team colours as the engine packs them (r | g << 8 | b << 16 | a << 24).
const TEAM_COLOURS = [0xff2a64e6, 0xff1c1cd9, 0xff33b833, 0xff20c8e6];

// Three definitions: a small unit, a building, a unit too small to see from afar.
const TANK = 1;
const TANK_PIECES = 2; // its hull and its turret (assets.mjs)
const TURRET_TURN = 0.05; // radians per frame
const DEFS = [
  { id: 1, size: 32, height: 24, name: "tank", iconType: 1 },
  { id: 2, size: 96, height: 60, name: "factory" },
  { id: 3, size: 8, height: 8, name: "scout" },
];

// Three weapons: a cannon (ShotKind 1), a laser (3) and a walker's footstep,
// harmless (a script detonates it at every step: no fireball), colours packed as
// the engine does.
const WEAPONS = [
  {
    id: 0,
    kind: 1,
    colour: 0xff40c0ff,
    size: 3,
    thickness: 1,
    areaOfEffect: 30,
    range: 600,
    name: "cannon",
  },
  {
    id: 1,
    kind: 3,
    colour: 0xff3030ff,
    size: 2,
    thickness: 2,
    areaOfEffect: 8,
    range: 400,
    name: "laser",
  },
  {
    id: 2,
    kind: 1,
    colour: 0xffffffff,
    size: 2.5,
    thickness: 1,
    areaOfEffect: 64,
    range: 0,
    name: "footstep",
    harmless: true,
  },
];
const FOOTSTEP = 2;
// Two feature definitions: a wreck (its model is the tank's) and an engine tree.
const WRECK = 1;
const TREE = 2;
const FEATURE_DEFS = [
  {
    id: WRECK,
    flags: 3, // present, model known
    footprintX: 32,
    footprintZ: 32,
    height: 24,
    radius: 16,
    name: "tank_dead",
    model: "tank.s3o",
    textures: ["", ""],
  },
  { id: TREE, flags: 5, footprintX: 16, footprintZ: 16, height: 0, radius: 0, name: "treetype0" },
];
const FEATURE_SLOTS = 8;
const GAIA = 3;
const TILT = [0, 0, Math.sin(0.3), Math.cos(0.3)]; // a turn by 0.6 rad about z: leaning towards -x
const EXPLOSION = 1; // EventType
const NO_UNIT = 0xffffffff;
const SHOT_AGE = 10; // frames since the check's projectile was keyframed

// The tank's icon type (its bitmap is in syntheticFiles), after the default type 0.
const ICON_TYPES = [
  { flags: 1, size: 1, distance: 1, name: "default", bitmap: "" },
  { flags: 1, size: 1.5, distance: 1, name: "tank", bitmap: "icons/tank.tga" },
];
const FACTORY = 2;
const BUILDERS = 4;

// The engine's default light for a map that sets none (CMapInfo::ReadLight).
const LIGHTING = {
  sunDirection: [0, 1 / Math.sqrt(5), 2 / Math.sqrt(5)],
  specularExponent: 100,
  modelAmbient: [0.4, 0.4, 0.4],
  modelDiffuse: [0.7, 0.7, 0.7],
  modelSpecular: [0.7, 0.7, 0.7],
};

// Height at world position (x, z), in world units: below 0 in the valleys.
function hill(x, z) {
  return 120 * Math.sin(x / SQUARE / 20) * Math.cos(z / SQUARE / 28) + 40;
}

function hills() {
  const heights = new Float32Array(SIZE * SIZE);
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) heights[z * SIZE + x] = hill(x * SQUARE, z * SQUARE);
  }
  return heights;
}

// Unit i of a team drives round that team's centre.
function unitsAt(frame) {
  const centre = (SIZE - 1) * SQUARE;
  return Array.from({ length: UNITS }, (_, i) => {
    const team = i % TEAMS;
    const angle = (i / UNITS) * 2 * Math.PI + frame * 0.01;
    const cx = centre * (0.3 + 0.4 * (team % 2));
    const cz = centre * (0.3 + 0.4 * Math.floor(team / 2));
    const r = 150 + 3 * i;
    const x = cx + r * Math.cos(angle);
    const z = cz + r * Math.sin(angle);
    const def = DEFS[i % DEFS.length].id;
    return { id: i, team, def, x, y: Math.max(0, hill(x, z)), z, heading: -angle };
  });
}

// What the interface's graphs read once a second: each team's unit
// count, its running statistics (damage received growing with time) and,
// at GAME_EVENT_FRAME, a first tier 2 unit and a nuclear launch.
const GAME_EVENT_FRAME = 60;

function publishGameStatistics(block, frame, unitFrame) {
  block.publishTeamStates(frame, teamStates(unitFrame));
  block.publishTeamStatistics(
    frame,
    teams().map((t) => ({ damageReceived: (t.id + 1) * frame, damageDealt: frame })),
  );
  if (frame === GAME_EVENT_FRAME)
    block.appendGameEvents([
      { frame, kind: 2, team: 0, allyTeam: 0, def: DEFS[1].id, unitId: 1 },
      { frame, kind: 4, team: 1, allyTeam: 1, def: 0, unitId: NO_UNIT },
    ]);
}

// Each team's unit count, for the interface's graphs.
function teamStates(frame) {
  const resource = { current: 0, storage: 0, pull: 0, income: 0, expense: 0, share: 0, excess: 0 };
  const units = unitsAt(frame);
  return teams().map((t) => ({
    dead: false,
    unitCount: units.filter((u) => u.team === t.id).length,
    metal: resource,
    energy: resource,
  }));
}

function players() {
  return teams().map((t) => ({
    id: t.id,
    team: t.id,
    flags: 0,
    cpuUsage: 0,
    ping: 0,
    rank: -1,
    country: "",
    name: t.name,
  }));
}

function unitDefs() {
  return DEFS.map((d) => ({
    id: d.id,
    flags: 3,
    footprintX: d.size,
    footprintZ: d.size,
    height: d.height,
    radius: d.size / 2,
    name: d.name,
    model: `${d.name}.s3o`, // scout.s3o does not exist
    textures: ["", ""],
    iconType: d.iconType ?? 0,
  }));
}

function teams() {
  return TEAM_COLOURS.map((colour, id) => ({
    id,
    allyTeam: id % 2,
    colour,
    flags: 1,
    name: `player ${id}`,
  }));
}

// One solid BC1 block (both endpoints the same RGB565 colour).
function solidBlock(r, g, b) {
  const colour = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  return [colour & 0xff, colour >> 8, colour & 0xff, colour >> 8, 0, 0, 0, 0];
}

// A BC1 texture with its mips: green-brown bands and a lighter grid.
function generatedTexture() {
  const levels = [];
  for (let size = TEXTURE; size >= 4; size /= 2) {
    const blocks = size / 4;
    const data = new Uint8Array(blocks * blocks * 8);
    for (let by = 0; by < blocks; by++) {
      for (let bx = 0; bx < blocks; bx++) {
        const u = bx / blocks;
        const v = by / blocks;
        const band = 0.5 + 0.5 * Math.sin(12 * u + 7 * v);
        const grid = (bx % 8 === 0 || by % 8 === 0) && blocks >= 32 ? 50 : 0;
        const block = solidBlock(60 + 90 * band + grid, 110 + 60 * (1 - band) + grid, 40 + grid);
        data.set(block, (by * blocks + bx) * 8);
      }
    }
    levels.push({ width: size, height: size, data, bytesPerRow: blocks * 8, rowsPerImage: blocks });
  }
  return levels;
}

// What the engine side does with a new asset request: copy the file's bytes
// outside the block and say where they are.
function answerAsset(block, files, answered) {
  const request = block.assetRequest();
  if (request.sequence === answered || (request.sequence & 1) !== 0) return answered;
  const bytes = files.get(request.path.toLowerCase());
  if (bytes) new Uint8Array(block.bytes.buffer, ASSETS_AT, bytes.length).set(bytes);
  block.publishAssetResponse({
    requestSequence: request.sequence,
    status: bytes ? ASSET_OK : ASSET_NOT_FOUND,
    byteLength: bytes?.length ?? 0,
    dataOffset: ASSETS_AT - BLOCK_AT,
  });
  return request.sequence;
}

const isTank = (unit) => unit.def === TANK;

// The tanks get their pieces once, as the engine side does when a unit appears.
function addTankPieces(block) {
  for (const unit of unitsAt(0).filter(isTank)) block.addPieces(unit.id, TANK, TANK_PIECES, 0);
}

// Every tank's turret turned to `angle` (radians about y), its hull at rest.
function turnTurrets(block, frame, angle) {
  const changes = [
    { piece: 0, translation: [0, 0, 0], rotation: [0, 0, 0] },
    { piece: 1, translation: [0, 10, 4], rotation: [0, angle, 0] },
  ];
  for (const unit of unitsAt(0).filter(isTank)) block.writePieces(unit.id, frame, changes);
}

// One frame: the units (or only the tanks) where they are at `unitFrame`, the
// turrets at `angle`.
function publish(block, frame, unitFrame, angle, onlyTanks = false) {
  turnTurrets(block, frame, angle);
  const units = unitsAt(unitFrame).filter((u) => !onlyTanks || isTank(u));
  block.publishFrame(frame, units, { records: 0, units: 0 });
}

// What the engine side does each frame: publish the units and their pieces,
// echo the camera and apply the latest playback and asset requests. While paused,
// step(angle) publishes one more frame with only the tanks (nothing else in
// front of them), where they stopped, their turrets at `angle`, and returns its
// number; such a frame begins a new seek epoch, so it is drawn as it is.
function startPublishing(block) {
  const files = syntheticFiles();
  let asset = 0;
  let frame = 0;
  let unitFrame = 0;
  let budget = 0; // frames due at the speed asked for
  const status = { frame: 0, speedFactor: 1, wantedSpeed: 1, paused: false, requestSequence: 0 };
  const timer = setInterval(() => {
    const request = block.playbackRequest();
    if (request.sequence !== status.requestSequence && (request.sequence & 1) === 0) {
      status.requestSequence = request.sequence;
      status.paused = request.paused;
      if (request.speed > 0) status.wantedSpeed = Math.min(MAX_SPEED, request.speed);
      status.speedFactor = status.wantedSpeed;
    }
    budget = status.paused ? 0 : budget + status.speedFactor;
    for (; budget >= 1; budget--) {
      unitFrame = frame;
      if (block.nextFrame(frame)) block.publishPlaybackStatus({ ...status, frame });
      publish(block, frame, unitFrame, frame * TURRET_TURN);
      if (frame % 30 === 0) publishGameStatistics(block, frame, unitFrame);
      frame++;
    }
    block.echoCamera(frame);
    block.publishPlaybackStatus({ ...status, frame });
    asset = answerAsset(block, files, asset);
  }, FRAME_MS);
  // A frame published while paused is a jump while paused: a new epoch.
  const jump = () => {
    block.nextFrame(frame, true);
    block.publishPlaybackStatus({ ...status, frame });
    return frame++;
  };
  const step = (angle) => {
    const at = jump();
    publish(block, at, unitFrame, angle, true);
    return at;
  };
  const shots = () => publishShots(block, jump());
  const field = () => fieldScenes(block, jump);
  const far = () => farScenes(block, jump, unitFrame);
  return { timer, step, shots, field, far };
}

// The battlefield check's scenes (field-check.mjs): one tank at a time near
// the map's centre, and a wreck and a tree.
function fieldScenes(block, nextFrame) {
  const c = ((SIZE - 1) * SQUARE) / 2;
  const ground = (x, z) => [x, Math.max(0, hill(x, z)), z];
  const unitScene = (extra) => {
    const at = ground(c, c + 120);
    const publish = (overrides) => {
      const frame = nextFrame();
      const unit = { id: 0, team: 0, def: TANK, x: at[0], y: at[1], z: at[2], ...overrides };
      block.publishFrame(frame, [unit], { records: 0, units: 0 });
      return frame;
    };
    return { def: TANK, at, publish, ...extra };
  };
  const wreck = ground(c - 35, c - 120);
  const tree = ground(c + 35, c - 120);
  const publishFeatures = () => {
    const frame = nextFrame();
    const events = [
      block.writeFeature(0, { frame, def: WRECK, team: 1, position: wreck, heading: 0.4 }),
      block.writeFeature(1, { frame, def: TREE, team: GAIA, position: tree }),
    ];
    block.endFeatures();
    block.publishEvents(events);
    block.publishFrame(frame, [], { records: 0, units: 0 });
    return frame;
  };
  const removeFeatures = () => {
    const events = [block.removeFeature(0, 0), block.removeFeature(1, 0)];
    block.endFeatures();
    block.publishEvents(events);
  };
  return {
    view: viewScene(block, unitScene({})),
    tilt: unitScene({ tilt: TILT }),
    construction: unitScene({ built: 0.5 }),
    bar: unitScene({ health: 0.25 }),
    features: {
      wreck,
      tree,
      wreckDef: WRECK,
      treeCentreY: TREE_SHAPE.height / 3,
      publishFeatures,
      removeFeatures,
    },
  };
}

// The view check's scene: the field's tank (team 0, ally team 0) seen by
// ally team 1, whose line of sight covers the map's west half (x below the
// middle) or nothing; and the tank alone, for its selection ring.
function viewScene(block, tank) {
  const middle = GRID_CELLS / 2;
  const westHalf = Uint8Array.from({ length: GRID_CELLS * GRID_CELLS }, (_, i) =>
    i % GRID_CELLS < middle ? 1 : 0,
  );
  // the cells west of `cells` seen
  const westOfCell = (cells) =>
    Uint8Array.from({ length: GRID_CELLS * GRID_CELLS }, (_, i) =>
      i % GRID_CELLS < cells ? 1 : 0,
    );
  let sequence = 0;
  const publishView = (allyTeam, tankFlags, grid = westHalf) => {
    const frame = tank.publish({});
    sequence += 2;
    block.publishView(
      { allyTeam, sinceFrame: frame, requestSequence: sequence },
      { frame, flags: { 0: tankFlags }, grid: allyTeam < 0 ? null : grid },
    );
    return frame;
  };
  const westOf = (x) => x < middle * GRID_CELL;
  return {
    ...tank,
    publishView,
    westOf,
    middleX: middle * GRID_CELL,
    cell: GRID_CELL,
    seenWestOf: (cells) => westOfCell(middle + cells),
  };
}

// The far check's scenes (far-check.mjs): the tanks where they stopped, and
// a tank building a factory, its nano piece the turret.
function farScenes(block, nextFrame, unitFrame) {
  const c = ((SIZE - 1) * SQUARE) / 2;
  const ground = (x, z) => [x, Math.max(0, hill(x, z)), z];
  const publishTanks = () => {
    const frame = nextFrame();
    block.publishFrame(frame, unitsAt(unitFrame).filter(isTank), { records: 0, units: 0 });
    return frame;
  };
  const builder = ground(c - 60, c);
  const site = ground(c + 60, c);
  const target = [site[0], site[1] + DEFS[FACTORY - 1].height / 2, site[2]];
  const publishBuild = () => {
    const frame = nextFrame();
    const units = [
      { id: 0, team: 0, def: TANK, x: builder[0], y: builder[1], z: builder[2] },
      { id: 1, team: 0, def: FACTORY, x: site[0], y: site[1], z: site[2], built: 0.5 },
    ];
    block.publishBuilders(frame, [
      {
        builderId: 0,
        action: 1,
        targetType: 1,
        team: 0,
        nanoPieces: [1],
        targetId: 1,
        target,
        targetRadius: 48,
      },
    ]);
    block.publishFrame(frame, units, { records: 0, units: 0 });
    return frame;
  };
  const stopBuild = () => block.publishBuilders(nextFrame(), []);
  return {
    icons: { centre: [c, 0, c], publish: publishTanks },
    stream: { builder, target, publish: publishBuild, done: stopBuild },
  };
}

// The shot check's frame: no units, a shell keyframed SHOT_AGE frames ago whose
// path (velocity and gravity) brings it to `projectile` now, an explosion, and
// a footstep's explosion, which must not be drawn (were it drawn, the
// effects' pixels would centre far from the explosion).
function publishShots(block, frame) {
  const c = ((SIZE - 1) * SQUARE) / 2;
  const projectile = [c - 40, Math.max(0, hill(c - 40, c)) + 60, c];
  const explosion = [c + 40, Math.max(0, hill(c + 40, c)) + 40, c];
  const [velocity, acceleration, k] = [[1, 0, 0], [0, -0.05, 0], SHOT_AGE];
  const start = projectile.map((p, i) => p - k * velocity[i] - (acceleration[i] * k * (k + 1)) / 2);
  const keyframe = frame - k;
  const shell = {
    frame: keyframe,
    id: 1,
    kind: 1,
    team: 0,
    weapon: 0,
    owner: 0,
    createdFrame: keyframe,
  };
  const slot = block.addProjectile({ ...shell, position: start, velocity, acceleration });
  block.endProjectiles();
  const footstep = [c, Math.max(0, hill(c, c - 60)) + 5, c - 60];
  block.publishEvents([
    { frame, type: EXPLOSION, kind: 1, weapon: 0, position: explosion, radius: 30, unit: NO_UNIT },
    { frame, type: EXPLOSION, kind: 1, weapon: FOOTSTEP, position: footstep, radius: 64, unit: 0 },
  ]);
  block.publishFrame(frame, [], { records: 0, units: 0 }, 1);
  const done = () => {
    block.removeProjectile(slot);
    block.endProjectiles();
  };
  return { frame, projectile, explosion, done };
}

function writeBlock(buffer) {
  const dims = {
    maxUnits: UNITS,
    width: SIZE,
    height: SIZE,
    squareSize: SQUARE,
    unitDefCount: DEFS.length + 1,
    teamCount: TEAMS,
    pieceCapacity: UNITS * TANK_PIECES,
    weaponDefCount: WEAPONS.length,
    projectileCapacity: 64,
    eventCapacity: 256,
    featureDefCount: FEATURE_DEFS.length + 1,
    featureCapacity: FEATURE_SLOTS,
    iconTypeCount: ICON_TYPES.length,
    builderCapacity: BUILDERS,
    playerCount: TEAMS,
    gridWidth: GRID_CELLS,
    gridHeight: GRID_CELLS,
    gridCellSize: GRID_CELL,
    statisticsHistoryFrames: 450,
    gameEventCapacity: 16,
  };
  const block = new SyntheticBlock(buffer, BLOCK_AT, dims);
  block.publishUnitDefs(unitDefs());
  block.publishFeatureDefs(FEATURE_DEFS);
  block.endFeatures();
  block.publishTeams(teams());
  block.publishPlayers(players());
  block.publishWeaponDefs(WEAPONS);
  block.publishIconTypes(ICON_TYPES);
  const map = {
    flags: 1, // has water
    minHeight: -80,
    maxHeight: 160,
    waterSurfaceColour: [0.8, 0.9, 1],
    waterPlaneColour: [0, 0.2, 0.4],
    name: "Synthetic hills",
    fileName: "maps/synthetic.smf",
  };
  block.publishMap(hills(), map, LIGHTING);
  addTankPieces(block);
  return block;
}

// The tank and the factory load (and the wreck, whose model is the tank's),
// the scout has no model file.
function modelProblems(models) {
  const failed = models.failed.map((f) => f.file);
  const expected = 3; // feature models load even when features are not drawn
  if (models.models === expected && failed.length === 1 && failed[0] === "scout.s3o") return [];
  return [`models: ${models.models} loaded, failed ${JSON.stringify(models.failed)}`];
}

export async function runSynthetic(canvas, params) {
  const options = {
    ...viewerOptions(params),
    ...testOptions(params),
    checkFrame: 60,
    measureSeconds: 3,
    benchFrames: 60,
    captureFrames: [],
    playback: true,
  };
  const buffer = new SharedArrayBuffer(1 << 24);
  const block = writeBlock(buffer);
  publish(block, 0, 0, 0);
  const { timer, step, shots, field, far } = startPublishing(block);
  try {
    const reader = new InterfaceReader(buffer, BLOCK_AT);
    const renderer = options.renderer;
    const { viewer, adapter, gpu, gpuErrors } = await createViewer(canvas, reader, { renderer });
    viewer.showPieces = options.pieces;
    viewer.showShots = options.shots;
    viewer.showFeatures = options.features;
    viewer.showBars = options.bars;
    viewer.showIcons = options.icons;
    viewer.showBuilds = options.builds;
    const useBc = options.bc && viewer.supportsBc;
    viewer.setMapTexture(minimapTexture(generatedTexture(), useBc, decodeBc1));
    if (options.models)
      viewer.enableModels(modelAssets((path) => viewer.findAsset(path), { bc: useBc }));
    if (options.icons) viewer.enableIcons(iconAssets((path) => viewer.findAsset(path)));
    const engineUi = mountEngineUi({
      viewer,
      hud: null,
      canvas,
      lastFrame: () => LAST_FRAME,
      replay: Promise.resolve(null),
      restart: () => {},
      sound: false, // a synthetic block has no sound table
    });
    const ui = {
      controls: interfaceControls(engineUi),
      check: () => checkInterface(engineUi, viewer, { seekSeconds: 10 }),
    };
    const measured = await checkAndMeasure(viewer, reader, options, {}, null, ui);
    engineUi.stop();
    const parts = options.models ? await checkPartMoves(viewer, TANK, step, [0, 0.8]) : null;
    const shotCheck = await checkShotsDrawn(viewer, shots);
    const scenes = field();
    const fieldCheck = options.models ? await checkBattlefield(viewer, scenes) : null;
    const viewCheck = options.models ? await checkView(viewer, scenes.view) : null;
    const farCheck = options.models ? await checkFar(viewer, far()) : null;
    const models = viewer.models && {
      ...viewer.models.loader,
      gpu: viewer.models.gpu,
      pieces: viewer.models.pieces,
      paletteBytes: viewer.models.paletteBytes,
    };
    const problems = [
      ...(options.models ? modelProblems(models) : []),
      ...(parts?.problems ?? []),
      ...shotCheck.problems,
      ...(fieldCheck?.problems ?? []),
      ...(viewCheck?.problems ?? []),
      ...(farCheck?.problems ?? []),
      ...measured.pixels.problems,
      ...measured.camera.problems,
      ...measured.playback.problems,
      ...(measured.interface?.problems ?? []),
      ...gpuErrors.map((e) => `GPU: ${e}`),
    ];
    const canvasSize = [canvas.width, canvas.height];
    const result = {
      adapter,
      gpu,
      bc: useBc,
      gpuErrors,
      canvas: canvasSize,
      models,
      parts,
      shots: shotCheck,
      field: fieldCheck,
      view: viewCheck,
      far: farCheck,
      ...measured,
    };
    return problems.length > 0 ? { ...result, error: problems.join("; ") } : result;
  } finally {
    clearInterval(timer);
  }
}
