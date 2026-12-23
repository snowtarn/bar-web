// What the viewer page checks and measures once it draws: pixels read back from
// the canvas, the camera round trip and the playback channel through the engine
// side, frame times with and without vsync, and pictures at chosen unit counts.
// Shared by the replay viewer and the synthetic test page (tests/browser/pages/synthetic).

import { modelSummary } from "../../../../pages/player/viewer/model-assets.mjs";
import { frames, seconds, until } from "../../../../pages/player/viewer/waits.mjs";
import {
  census,
  colourMatch,
  colourVariety,
  compactBlockCopy,
  highestMask,
  meanDifference,
  newCameraEcho,
  PixelClass,
  teamMaskedColour,
} from "../../../../renderer/ts/scene/dist/index.js";
import {
  judgeCloseUp,
  judgeEcho,
  judgeModelCloseUp,
  judgeOverview,
  judgePlayback,
  movedBetween,
} from "./checks.mjs";
import { pngDataUrl } from "./snapshot.mjs";
import { battleSpot, densestCell, fieldSpot, unitPoints } from "./views.mjs";

const ECHO_TIMEOUT_MS = 10_000;
const PLAYBACK_TIMEOUT_MS = 10_000;
const PAUSE_SETTLE_S = 0.3; // after pausing: drawing has reached the last frame
const PAUSE_WAIT_S = 10; // a pause must hold within this long
const CLOSE_UP_HALF = 80; // world units around the unit the close-up looks at
const GROUP_HALF = 500; // world units around the unit a late-game close-up looks at
const CHECK_SPEED = 2;
const MEASURE_SPEED = 1;
const SNAPSHOT_WIDTH = 1200;
const SLOW_BEFORE_CHECK_FRAMES = 300; // with before=N: game speed for the last 10 s before the check
const MODEL_WAIT_S = 120; // the checks wait at most this long for the models in use
const VIEW_WAIT_S = 10; // a capture waits at most this long for a view to arrive
const ARMY_HALF = 250; // world units around the densest spot of an army or a base
const BATTLE_HALF = 400; // world units around the densest spot of projectiles
const SPOT_CELL = 512;
// The view the reference pictures of the engine's own renderer show: the
// units' centroid at BAR's default camera, nearly from above; the half width is
// estimated from those pictures.
const CENTROID_HALF = 1400;
const CENTROID_PITCH = 1.3;
const MIN_MASK = 128; // model pixels count as team colour from a mask of half on
const MOTION_HALF = 40; // world units around the unit whose parts are pictured moving
const MOTION_PICTURES = 4;
const MOTION_INTERVAL_S = 0.2;

function focusOnUnit(viewer, index, half) {
  const [x, y, z] = viewer.units.position(viewer.units.id(index));
  viewer.focus(x, y, z, half);
}

// The first live unit drawn as its model, or -1.
function unitWithModel(viewer) {
  const { units } = viewer;
  for (let i = 0; i < units.count; i++) if (viewer.hasModel(units.def(units.id(i)))) return i;
  return -1;
}

// Looks at the densest spot of units on the ground that move (army; aircraft
// would fly out of view while it is measured) or of buildings (base); returns
// the spot, or null if there are no such units.
function focusOnSpot(viewer, buildings) {
  const points = unitPoints(viewer).filter((p) => p.building === buildings && p.onGround);
  const spot = densestCell(points, SPOT_CELL);
  if (!spot) return null;
  const near = points.filter((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < SPOT_CELL);
  const y = near.reduce((sum, p) => sum + p.y, 0) / near.length;
  viewer.focus(spot.x, y, spot.z, ARMY_HALF);
  return { ...spot, y };
}

// Looks at the densest spot of projectiles in flight; returns it, or null if none is.
function focusOnBattle(viewer) {
  const spot = battleSpot(viewer.liveShots(viewer.drawnFrame()));
  if (spot) viewer.focus(spot.x, spot.y, spot.z, BATTLE_HALF);
  return spot;
}

function writtenCamera(viewer, reader) {
  const { camera } = viewer;
  return {
    sequence: reader.cameraWritten,
    position: Array.from(camera.eye),
    target: Array.from(camera.target),
    fovY: camera.fovY,
  };
}

// Waits until the engine side echoes the camera written last.
async function cameraRoundTrip(viewer, reader) {
  const written = writtenCamera(viewer, reader);
  const echo = newCameraEcho();
  const started = performance.now();
  const answered = () => reader.readCameraEcho(echo) && echo.inputSequence >= written.sequence;
  if (!(await until(answered, ECHO_TIMEOUT_MS)))
    return { written, problems: [`no camera echo within ${ECHO_TIMEOUT_MS} ms`] };
  const plain = { ...echo, position: Array.from(echo.position), target: Array.from(echo.target) };
  return {
    written,
    echo: plain,
    latencyMs: Math.round(performance.now() - started),
    problems: judgeEcho(written, plain),
  };
}

// Asks for a playback state (by default straight through the renderer; `ask`
// for the interface's own controls) and waits until the engine side reports it applied.
export async function askPlayback(viewer, playback, ask = () => viewer.setPlayback(playback)) {
  ask();
  const sequence = viewer.playbackWritten;
  const started = performance.now();
  const applied = () =>
    viewer.playback.requestSequence === sequence &&
    viewer.playback.paused === playback.paused &&
    (playback.speed === 0 || viewer.playback.wantedSpeed === playback.speed);
  const ok = await until(applied, PLAYBACK_TIMEOUT_MS);
  return { ms: Math.round(performance.now() - started), state: ok ? { ...viewer.playback } : null };
}

// The frames simulated in the first second without any, or in the last of PAUSE_WAIT_S. The
// engine's pause stops its server from sending frames, and those already sent still run: how
// long that takes depends on the machine's load. The engine side's frame, not the one drawn: a
// slow renderer still catches up with frames simulated before the pause.
export async function framesWhilePaused(viewer, second = () => seconds(1)) {
  let ran = 0;
  for (let i = 0; i < PAUSE_WAIT_S; i++) {
    const before = viewer.playback.frame;
    await second();
    ran = viewer.playback.frame - before;
    if (ran === 0) break;
  }
  return ran;
}

// Speed and pause through the playback channel, then back to the speed before;
// with `controls` (interface-check.mjs) by the interface's own buttons.
async function playbackRoundTrip(viewer, controls = null) {
  const before = viewer.playback.wantedSpeed;
  const by = (action) => (controls ? action : undefined);
  const speed = {
    wanted: CHECK_SPEED,
    byInterface: controls !== null,
    ...(await askPlayback(
      viewer,
      { speed: CHECK_SPEED, paused: false },
      by(() => controls.setSpeed(CHECK_SPEED)),
    )),
  };
  const pause = await askPlayback(
    viewer,
    { speed: 0, paused: true },
    by(() => controls.togglePause()),
  );
  pause.framesWhilePaused = await framesWhilePaused(viewer);
  const resumed = await askPlayback(
    viewer,
    { speed: before, paused: false },
    by(() => controls.resume(before)),
  );
  const result = { before, speed, pause, resumed };
  return { ...result, problems: judgePlayback(result) };
}

// Three readbacks from one camera: classes, colours, colours without the map texture.
async function frameSet(viewer) {
  await frames(3);
  const classes = await viewer.readCanvas({ classes: true });
  const colour = await viewer.readCanvas();
  const plain = await viewer.readCanvas({ textured: false });
  return { classes, colour, plain };
}

// Per team: the colour of its team-coloured pixels (boxes, markers, icons, and model
// pixels whose texture marks them as team colour) against the team's colour.
// Icons count: in the overview most units are far enough to be drawn as
// their icon (BAR's white shapes tinted with the team's colour), so without them a
// team whose units are all icons had too few pixels to be judged.
function teamColours(set, counts, teams) {
  const whole = [PixelClass.Unit, PixelClass.Marker, PixelClass.Icon];
  return Object.keys(counts).map((key) => {
    const team = Number(key);
    const minMask = Math.max(MIN_MASK, Math.round(0.9 * highestMask(set.classes, team)));
    const { colour: seen, pixels } = teamMaskedColour(
      set.classes,
      set.colour,
      team,
      whole,
      minMask,
    );
    const expected = teams[team]?.colour ?? null;
    const match = seen && expected ? colourMatch(seen, expected) : 0;
    return { team, pixels, seen, expected, match };
  });
}

function summarise(set, teams) {
  const counts = census(set.classes);
  return {
    census: counts,
    textureDifference: meanDifference(set.classes, set.colour, set.plain, PixelClass.Terrain),
    textureVariety: colourVariety(set.classes, set.colour, PixelClass.Terrain),
    teamColours: teamColours(set, counts.unitsByTeam, teams),
  };
}

async function pixelChecks(viewer, into) {
  viewer.fitMap();
  const set = await frameSet(viewer);
  const overview = summarise(set, viewer.teams);
  const expect = { textured: viewer.textured, water: viewer.map.hasWater, markers: true };
  into.snapshots.overview = await pngDataUrl(set.colour, SNAPSHOT_WIDTH);
  into.snapshots.overviewClasses = await pngDataUrl(set.classes, SNAPSHOT_WIDTH);
  const withModel = unitWithModel(viewer);
  focusOnUnit(viewer, Math.max(0, withModel), CLOSE_UP_HALF);
  const closeUpSet = await frameSet(viewer);
  const closeUp = census(closeUpSet.classes);
  into.snapshots.closeUp = await pngDataUrl(closeUpSet.colour, SNAPSHOT_WIDTH);
  into.snapshots.closeUpClasses = await pngDataUrl(closeUpSet.classes, SNAPSHOT_WIDTH);
  const judged = [judgeOverview(overview, expect), judgeCloseUp(closeUp)];
  const model = withModel >= 0 ? modelCloseUp(viewer, withModel, closeUpSet, closeUp) : null;
  if (model) judged.push(model);
  else if (viewer.models) judged.push({ problems: ["no unit is drawn as its model"] });
  return {
    overview,
    closeUp,
    model,
    expect,
    ...judged[0],
    ...judged[1],
    problems: judged.flatMap((j) => j.problems),
  };
}

// The close-up of unit `index`, drawn as its model, in its team's colour?
function modelCloseUp(viewer, index, set, counts) {
  const id = viewer.units.id(index);
  const team = viewer.units.team(id);
  // The pixels whose mask is near the highest in view (a faction's textures may
  // never mark a pixel fully as team colour).
  const minMask = Math.max(MIN_MASK, Math.round(0.9 * highestMask(set.classes, team)));
  const masked = { ...teamMaskedColour(set.classes, set.colour, team, [], minMask), minMask };
  const expected = viewer.teams[team]?.colour ?? null;
  const match = masked.colour && expected ? colourMatch(masked.colour, expected) : 0;
  const unit = {
    id,
    team,
    def: viewer.units.def(id),
    name: viewer.unitDefs[viewer.units.def(id)]?.name,
  };
  const judged = judgeModelCloseUp({ census: counts, masked, expected, match });
  return { unit, masked, expected, match, ...judged };
}

function movingUnits(units) {
  let moving = 0;
  for (let i = 0; i < units.count; i++) if (units.moved(units.id(i))) moving++;
  return moving;
}

// Where each live unit is now, by id (taken outside the draw loop).
function positions(units) {
  const at = new Map();
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const [x, , z] = units.position(id);
    at.set(id, [x, z]);
  }
  return at;
}

function memory(engineMemory) {
  return {
    wasmBytes: engineMemory?.buffer.byteLength ?? null,
    jsHeapBytes: performance.memory?.usedJSHeapSize ?? null,
  };
}

async function measure(viewer, options) {
  await frames(2);
  viewer.frameTimes.reset();
  viewer.cpuTimes.reset();
  viewer.resetShotPeaks();
  const start = { frame: viewer.units.frame, at: performance.now(), drawn: viewer.framesDrawn };
  const before = positions(viewer.units);
  await seconds(options.measureSeconds);
  const unitsMoved = movedBetween(before, positions(viewer.units));
  const elapsed = (performance.now() - start.at) / 1000;
  return {
    seconds: elapsed,
    framesDrawn: viewer.framesDrawn - start.drawn,
    simFramesPerSecond: (viewer.units.frame - start.frame) / elapsed,
    frameIntervalMs: viewer.frameTimes.summary(),
    cpuMsPerFrame: viewer.cpuTimes.summary(),
    unitsAtEnd: viewer.units.count,
    unitsMoved,
    shots: { ...viewer.shotStats },
  };
}

// At game speed with the whole map in view: frame times with vsync, then
// without, then pictures of the overview and of a group of units.
// Frame times in the current view: with vsync, then drawn back to back; what
// was drawn (models, boxes, markers, culled) at the end.
async function measureView(viewer, options) {
  const vsync = await measure(viewer, options);
  const uncapped = options.benchFrames > 0 ? await viewer.benchmark(options.benchFrames) : null;
  const { models, others, culled, definitions } = viewer.drawn;
  return {
    vsync,
    uncapped,
    drawn: { models, others, culled, definitions },
  };
}

async function picture(viewer) {
  await frames(3);
  return pngDataUrl(await viewer.readCanvas(), SNAPSHOT_WIDTH);
}

// A few pictures, a fifth of a second apart at game speed, of the unit with the
// most pieces among those whose pieces just changed: its parts moving. Null if
// no such unit is drawn.
async function motionPictures(viewer) {
  const index = viewer.liveliestUnit();
  if (index < 0) return null;
  const id = viewer.units.id(index);
  const pictures = [];
  for (let i = 0; i < MOTION_PICTURES; i++) {
    const at = viewer.units.indexOf(id);
    if (at < 0) break; // it died
    focusOnUnit(viewer, at, MOTION_HALF);
    pictures.push(await picture(viewer));
    await seconds(MOTION_INTERVAL_S);
  }
  return { id, def: viewer.units.def(id), pictures };
}

// The live unit (index among the live units) that best shows something: the
// most tilted aircraft (banking) or, failing that, the most tilted unit on the
// ground (a slope); the one being built nearest half way; the most damaged.
// -1 if there is none.
const BEING_BUILT = 4;

function tiltOf(units, id) {
  const up = units.up(id);
  return Math.acos(Math.min(1, Math.max(-1, up[1])));
}

function bestUnit(viewer, score) {
  const { units } = viewer;
  let [best, bestScore] = [-1, 0];
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    if (!viewer.hasModel(units.def(id))) continue;
    const s = score(id);
    if (s > bestScore) [best, bestScore] = [i, s];
  }
  return best;
}

// Tilts that show an aircraft banking or a unit on a slope without being a
// unit that is falling over as it dies (radians: the lowest, the best, the highest).
const BANKING = [0.25, 0.5, 1.0];
const SLOPE = [0.12, 0.3, 0.6];

function tiltedUnit(viewer, flying) {
  const { units, unitDefs } = viewer;
  const [low, best, high] = flying ? BANKING : SLOPE;
  return bestUnit(viewer, (id) => {
    if ((unitDefs[units.def(id)]?.canFly ?? false) !== flying || units.health(id) <= 0) return 0;
    const tilt = tiltOf(units, id);
    return tilt >= low && tilt <= high ? 1 / (1 + Math.abs(tilt - best)) : 0;
  });
}

function unitBeingBuilt(viewer) {
  const { units } = viewer;
  return bestUnit(viewer, (id) =>
    units.flags(id) & BEING_BUILT ? 1 - Math.abs(units.built(id) - 0.5) : 0,
  );
}

function damagedUnit(viewer) {
  const { units } = viewer;
  return bestUnit(viewer, (id) => (units.flags(id) & BEING_BUILT ? 0 : 1 - units.health(id)));
}

const FIELD_HALF = 220; // world units around the wrecks
const SUBJECT_HALF = 90; // around a tilted, unfinished or damaged unit
const SUBJECT_PITCH = 0.45; // radians above the horizon: low enough to see a tilt

// Pictures of the battlefield: wrecks and features, a tilted
// unit (an aircraft banking, else a unit on a slope), a unit under
// construction, a damaged unit with its health bar. Each says what it shows.
// Paused, so that the units picked are the ones pictured, where they were picked.
async function fieldPictures(viewer) {
  const restore = viewer.playback.wantedSpeed;
  await askPlayback(viewer, { speed: 0, paused: true });
  await seconds(PAUSE_SETTLE_S);
  const pictures = {};
  const info = {};
  const field = fieldSpot(viewer);
  if (field) {
    viewer.focus(field.x, field.y, field.z, FIELD_HALF);
    pictures.wrecks = await picture(viewer);
    info.wrecks = field;
  }
  const { units } = viewer;
  const idOf = (index) => (index < 0 ? -1 : units.id(index));
  const subjects = {
    banking: idOf(tiltedUnit(viewer, true)),
    slope: idOf(tiltedUnit(viewer, false)),
    building: idOf(unitBeingBuilt(viewer)),
    damaged: idOf(damagedUnit(viewer)),
  };
  const pitch = viewer.camera.pitch;
  viewer.camera.pitch = SUBJECT_PITCH;
  for (const [name, id] of Object.entries(subjects)) {
    const index = id < 0 ? -1 : units.indexOf(id);
    if (index < 0) continue;
    focusOnUnit(viewer, index, SUBJECT_HALF);
    pictures[name] = await picture(viewer);
    info[name] = {
      id,
      def: viewer.unitDefs[units.def(id)]?.name,
      tilt: tiltOf(units, id),
      built: units.built(id),
      health: units.health(id),
      bars: viewer.drawn.bars,
    };
  }
  viewer.camera.pitch = pitch;
  await askPlayback(viewer, { speed: restore, paused: false });
  return { pictures, info };
}

// Looks at the centroid of all units, as the engine's reference pictures do.
function focusOnCentroid(viewer) {
  const points = unitPoints(viewer);
  if (points.length === 0) return null;
  const mean = (key) => points.reduce((sum, p) => sum + p[key], 0) / points.length;
  const pitch = viewer.camera.pitch;
  viewer.camera.pitch = CENTROID_PITCH;
  viewer.focus(mean("x"), mean("y"), mean("z"), CENTROID_HALF);
  return { x: mean("x"), z: mean("z"), restore: () => (viewer.camera.pitch = pitch) };
}

// At game speed: frame times in the overview (the whole map) and in a close-up
// of the densest army (or, with battle, of the densest spot of projectiles),
// then pictures of the overview, the close-up and a base.
async function measureAt(viewer, options, source, battle = false) {
  const restore = viewer.playback.wantedSpeed;
  const units = viewer.units.count;
  const frame = viewer.units.frame;
  const speed = await askPlayback(viewer, { speed: MEASURE_SPEED, paused: false });
  viewer.fitMap();
  const overview = await measureView(viewer, options);
  const overviewPicture = await picture(viewer);
  const army =
    (battle ? focusOnBattle(viewer) : null) ??
    focusOnSpot(viewer, false) ??
    focusOnUnit(viewer, Math.floor(units / 2), GROUP_HALF);
  const closeUp = { spot: army, ...(await measureView(viewer, options)) };
  const armyPicture = await picture(viewer);
  const base = focusOnSpot(viewer, true);
  const basePicture = base ? await picture(viewer) : null;
  const centroid = focusOnCentroid(viewer);
  const centroidPicture = centroid ? await picture(viewer) : null;
  centroid?.restore();
  const motion = await motionPictures(viewer);
  const field = await fieldPictures(viewer);
  viewer.fitMap();
  await askPlayback(viewer, { speed: restore, paused: false });
  return {
    units,
    frame,
    battle,
    speedApplied: speed.state !== null,
    vsync: overview.vsync,
    uncapped: overview.uncapped,
    overview,
    closeUp,
    base,
    models: modelSummary(viewer),
    memory: memory(source?.memory),
    centroid: centroid && { x: centroid.x, z: centroid.z },
    motion: motion && { id: motion.id, def: motion.def },
    field: field.info,
    features: { live: viewer.features.count, scans: viewer.features.scans },
    snapshots: {
      overview: overviewPicture,
      closeUp: armyPicture,
      base: basePicture,
      centroid: centroidPicture,
      ...Object.fromEntries((motion?.pictures ?? []).map((p, i) => [`motion${i}`, p])),
      ...field.pictures,
    },
  };
}

// The checks at options.checkFrame. Results land in `into` as they are made, so
// a run that ends early still reports the steps it finished.
const step = (name, viewer) =>
  console.info(
    `[viewer] ${name} at sim frame ${viewer.units.frame}, ${viewer.framesDrawn} frames drawn`,
  );

async function checkOnce(viewer, reader, options, into, ui) {
  await playUpTo(viewer, options.checkFrame - SLOW_BEFORE_CHECK_FRAMES, options.speedBefore);
  await until(() => viewer.units.frame >= options.checkFrame);
  step("models", viewer);
  await Promise.race([viewer.modelsSettled(), seconds(MODEL_WAIT_S)]);
  into.modelsAtCheck = modelSummary(viewer);
  step("checks", viewer);
  into.checkFrame = viewer.units.frame;
  into.canvas = [viewer.canvasWidth, viewer.canvasHeight];
  into.units = viewer.units.count;
  into.moving = movingUnits(viewer.units);
  // Paused while reading back: the class and colour images of one view are
  // separate frames, and units moving between them would mix their colours.
  await askPlayback(viewer, { speed: 0, paused: true });
  await seconds(PAUSE_SETTLE_S);
  into.pixels = await pixelChecks(viewer, into);
  await askPlayback(viewer, { speed: 0, paused: false });
  step("camera", viewer);
  into.camera = await cameraRoundTrip(viewer, reader);
  step("playback", viewer);
  if (options.playback) into.playback = await playbackRoundTrip(viewer, ui?.controls ?? null);
  if (ui) {
    step("interface", viewer);
    into.interface = await ui.check();
  }
  viewer.fitMap();
  step("measure", viewer);
  into.vsync = await measure(viewer, options);
  step("benchmark", viewer);
  into.uncapped = await benchmarkOnce(viewer, options);
  viewer.fitMap();
}

// Plays at `speed` until simulation frame `frame`, then at the speed before (nothing when
// speed is 0 or the frame has passed).
export async function playUpTo(viewer, frame, speed) {
  if (speed <= 0 || viewer.units.frame >= frame) return;
  const before = viewer.playback.wantedSpeed || 1;
  await askPlayback(viewer, { speed, paused: false });
  await until(() => viewer.units.frame >= frame);
  await askPlayback(viewer, { speed: before, paused: false });
}

// Says every tenth frame: the paused game says nothing, and a loaded machine takes a minute here.
function frameTeller() {
  let frame = 0;
  return () => {
    if (frame++ % 10 === 0) console.info(`[viewer] benchmark: frame ${frame}`);
  };
}

// The frames drawn back to back (none when bench=0). With benchpause=1 the game is paused
// meanwhile: how long they take depends on the machine's load, and a game playing on
// meanwhile may end before the benchmark does.
export async function benchmarkOnce(viewer, options) {
  if (options.benchFrames <= 0) return null;
  const drawn = () => viewer.benchmark(options.benchFrames, frameTeller());
  if (!options.benchPause) return drawn();
  const { wantedSpeed } = viewer.playback;
  await askPlayback(viewer, { speed: 0, paused: true });
  await seconds(PAUSE_SETTLE_S);
  try {
    return await drawn();
  } finally {
    await askPlayback(viewer, { speed: wantedSpeed, paused: false });
  }
}

async function gzipBase64(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  const zipped = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < zipped.length; i += 0x8000)
    binary += String.fromCharCode(...zipped.subarray(i, i + 0x8000));
  return btoa(binary);
}

function concatenate(levels) {
  const out = new Uint8Array(levels.reduce((n, l) => n + l.data.length, 0));
  let at = 0;
  for (const level of levels) {
    out.set(level.data, at);
    at += level.data.length;
  }
  return out;
}

// A dump for drawing tests without an engine: at frame `at` the replay is
// paused, and a compact copy of the block (block-copy.ts) and the minimap's
// BC1 levels go into the result, gzipped; then it plays on.
async function capture(viewer, at, source, views = []) {
  await until(() => viewer.units.frame >= at);
  const restore = viewer.playback.wantedSpeed;
  const paused = await askPlayback(viewer, { speed: 0, paused: true });
  await frames(3);
  const frame = viewer.units.frame;
  const results = [await dump(source, { frame, label: `${frame}`, paused: paused.state !== null })];
  const before = viewer.viewAllyTeam;
  for (const allyTeam of views) {
    const shown = await showView(viewer, allyTeam);
    const label = `${frame}-view${allyTeam < 0 ? "all" : allyTeam}`;
    results.push(await dump(source, { frame, label, view: allyTeam, shown }));
  }
  if (views.length > 0) await showView(viewer, before);
  await askPlayback(viewer, { speed: restore, paused: false });
  return results;
}

// Asks for an ally team's view and waits (a few seconds at most) until its
// unit flags and grid are there; returns whether they came.
async function showView(viewer, allyTeam) {
  viewer.requestView(allyTeam);
  const shown = () =>
    allyTeam < 0
      ? viewer.sight.allyTeam === -1
      : viewer.sight.active && viewer.sight.gridActive && viewer.sight.allyTeam === allyTeam;
  return Promise.race([until(shown).then(() => true), seconds(VIEW_WAIT_S).then(() => false)]);
}

async function dump(source, fields) {
  const block = compactBlockCopy(source.memory.buffer, source.address);
  return {
    ...fields,
    blockBytes: block?.length ?? 0,
    blockGz: block && (await gzipBase64(block)),
    minimapGz: source.minimap && (await gzipBase64(concatenate(source.minimap))),
  };
}

// Everything the viewer checks and measures, in order: the checks at
// options.checkFrame (if any), a dump at each of options.captureFrames, then a
// measurement at each of options.unitCounts, then at each of options.battleFrames.
// source: {memory, address, minimap}; ui: {controls, check()}, the shared
// interface's playback controls and checks (interface-check.mjs), or null.
export async function checkAndMeasure(
  viewer,
  reader,
  options,
  into = {},
  source = null,
  ui = null,
) {
  into.snapshots = {};
  into.milestones = [];
  if (options.checkFrame !== null) await checkOnce(viewer, reader, options, into, ui);
  into.captures = [];
  for (const at of source ? options.captureFrames : [])
    into.captures.push(...(await capture(viewer, at, source, options.captureViews)));
  for (const count of options.unitCounts) {
    await until(() => viewer.units.count >= count);
    into.milestones.push(await measureAt(viewer, options, source));
  }
  for (const frame of options.battleFrames ?? []) {
    await until(() => viewer.units.frame >= frame);
    into.milestones.push(await measureAt(viewer, options, source, true));
  }
  if (options.speedAfter > 0)
    await askPlayback(viewer, { speed: options.speedAfter, paused: false });
  return into;
}
