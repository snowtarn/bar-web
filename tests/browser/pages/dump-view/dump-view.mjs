// The dump view: a viewer dump (capture=F) drawn from chosen cameras, with the
// game's own models and icons from a local content directory, and a picture
// (and, with bench=N, N frames drawn back to back) from each. No engine runs:
// the cheap way to look at a scene again and again, on a real GPU too.
//   block=URL, minimap=URL   the dump's two files
//   game=NAME                the game whose models and icons the frame is drawn with
//   content=P                content directory in BAR's layout (default /content)
//   mapfiles=P               the map's extracted files (rocks, ground textures), if given
//   overlay=P                replacement files (models, textures) read in place of the game's
//                            (renderer-page.sh dump-view --overlay; the result's `overlay`: those used)
//   ground=0                 the ground as the minimap alone
//   specular=0               the ground without its specular texture
//   width=W, height=H        the canvas in CSS pixels (default 1200 x 640)
//   pixels=WxH               the canvas in the screen's pixels, whatever the zoom (canvas-pixels.mjs)
//   shot=...                 the cameras (shots.mjs), repeatable
//   overlay's levels/        levels of detail of models (tools/model-levels), drawn at quality ultra or
//                            with try=levels1 (off by a pixel at most)
//   finer=BASE               finer models from a folder with a published set (tools/model-levels
//                            model-set.ts), read as the watch page does at quality ultra
//   previews=1               the overlay's textures as previews until something needs them whole
//   bench=N                  frames drawn back to back after each picture (default 0)
//   pieces=0, shots=0, features=0, bars=0, icons=0, builds=0   as on the viewer page
//   iconscale=S              the icon size setting's scale (0: icons off)
//   models=0                 no models read: units as they are while their models are on the way
//   pulse=1                  the benches read a new frame before each frame drawn
//                            (FramePulse: the dump's frame published again), as in a game
//   hud=1                    the viewer's own interface over the canvas (hud.mjs): minimap, info panel;
//                            the page is left showing the last shot, for a screenshot of the whole page
//   select=ID,ID...          these units selected (with hud=1: and in the info panel)
//   plates=0                 no dark ground around buildings (its atlas not read)
//   wrecks=0                 no dark ground under wrecks and rocks
//   jets=0                   no jet flames
//   orbs=0                   no glowing orbs
//   wakes=0                  no foam behind ships and wading units
//   craters=0                no scorch marks (BAR's decal atlas not read)
//   states=S                 every unit paralysed, stunned or cloaked, or mixed (unit-states.mjs)
//   unitbars=1               bars of shields, reloads, stockpiles and captures (unit-bars.mjs)
//   unitmarks=1              the marks of idle, waiting, repeating, ... units (unit-marks.mjs)
//   units=0                  draw the dump without its units (the ground and features alone)
//   without=A,B,...          after each shot's bench, bench again with each of these
//                            switched off in turn (switches.mjs; "all": all of them)
//   quality=P                the quality preset drawn with: low, medium, high
//                            (default: the renderer's default)
//   try=A,B+C,...            after each shot's benches, picture and bench it again
//                            with each of these candidates on in turn, over the preset
//                            (candidates.mjs; "none": a baseline; pictures <shot>-<A>.png)
//   msaa=4                   draw with 4 samples per pixel (default: as the preset)
//   renderer=R               webgpu or webgl2 to force one (default: auto, WebGPU
//                            when the browser offers an adapter, else WebGL2)
//   normals=1                also load the models' normal maps (for try=normalMaps;
//                            the preset's normalMaps loads them too)
//   picture=W                pictures at most W pixels wide (default: the canvas's
//                            width; a result with many full-size pictures is too large to return)
//   shadows=0                no shadows, whatever the preset (as the engine's
//                            Shadows=0; the comparison harness's reference draws none)
//   projectilemodels=0       projectiles as streaks alone (no
//                            projectile drawn as its weapon's model)
//   warmup=N                 N frames drawn back to back before the first shot, not
//                            reported, so that the GPU's clocks are up when the benches start
//   textures=T, texsize=S    astc or etc2: the phone set's variants (renderer-page.sh dump-view --phone) in
//                            place of the map's originals, at full (default) or half size
//   glupload=M               with WebGL2: how instances are uploaded, sub or orphan
//                            (default: the backend's)
//   place=...                shots in flight placed in the dump (placed-shots.mjs)
//   blast=..., ages=...      explosions placed in the dump, each shot at each of these ages (placed-blasts.mjs)
//   film=N                   films of N frames of them, one for each of try= (blast-film.mjs)
//   trailsfrom=URL,URL...    earlier dumps of the same game, oldest first: the smoke
//                            trails are laid through them first, as playing would lay
//                            them (a dump alone holds each projectile's latest keyframe);
//                            wakes too, which need the frame before the dump's at least

import { fetchGunzipped } from "../../../../pages/player/data/gzip.mjs";
import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { finerModels, withFinerModels } from "../../../../pages/player/viewer/finer-models.mjs";
import { mountHud } from "../../../../pages/player/viewer/hud.mjs";
import { JET_TABLE } from "../../../../pages/player/viewer/jet-table.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import {
  decalAssets,
  iconAssets,
  modelAssets,
  modelSummary,
} from "../../../../pages/player/viewer/model-assets.mjs";
import { ORB_TABLE } from "../../../../pages/player/viewer/orb-table.mjs";
import { PLATE_TABLE } from "../../../../pages/player/viewer/plate-table.mjs";
import { nextFrame } from "../../../../pages/player/viewer/waits.mjs";
import { WAKE_TABLE } from "../../../../pages/player/viewer/wake-table.mjs";
import { WEAPON_TABLE } from "../../../../pages/player/viewer/weapon-table.mjs";
import { WRECK_TABLE } from "../../../../pages/player/viewer/wreck-table.mjs";
import { minimapLevels } from "../../../../pages/player/watch/minimap-file.mjs";
import { decodeBc1 } from "../../../../renderer/ts/assets/dist/index.js";
import {
  FramePulse,
  InterfaceReader,
  isPreset,
  parseWaterLook,
  preset,
  rendererSetting,
} from "../../../../renderer/ts/scene/dist/index.js";
import { sizeCanvas } from "../canvas-pixels.mjs";
import { dumpGround, dumpSources, phoneSources } from "../dump-sources.mjs";
import { overlayLevels, overlayPreviews, withOverlay } from "../overlay.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { filmBlasts } from "./blast-film.mjs";
import { parseCandidates, withCandidatesOn } from "./candidates.mjs";
import { parseAges, placedBlasts } from "./placed-blasts.mjs";
import { placeShots } from "./placed-shots.mjs";
import { parseShots } from "./shots.mjs";
import { parseWithout, withSwitchedOff } from "./switches.mjs";
import { unitBars } from "./unit-bars.mjs";
import { unitMarks } from "./unit-marks.mjs";
import { unitStates } from "./unit-states.mjs";

async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
}

function look(viewer, shot) {
  viewer.camera.grounded = shot.kind !== "air";
  if (shot.kind === "overview") {
    viewer.fitMap();
    return true;
  }
  let at;
  if (shot.kind === "unit") {
    if (viewer.units.indexOf(shot.unit) < 0) return false;
    at = viewer.units.position(shot.unit);
  } else if (shot.kind === "air") at = [shot.x, shot.y, shot.z];
  else at = [shot.x, viewer.surfaceHeight(shot.x, shot.z), shot.z];
  viewer.camera.target.set(at);
  Object.assign(viewer.camera, { yaw: shot.yaw, pitch: shot.pitch, distance: shot.distance });
  return true;
}

// The viewer's own interface, if asked for (hud=1), with the units in select= selected.
function startHud(canvas, viewer, params, sources) {
  const select = (params.get("select") ?? "").split(",").filter(Boolean).map(Number);
  viewer.setSelection(select);
  if (params.get("hud") !== "1") return null;
  const hud = mountHud(document.body, viewer, { ...sources, canvas });
  hud.select(select);
  return hud;
}

function drawnCounts(viewer) {
  return {
    models: viewer.drawn.models,
    markers: viewer.drawn.others,
    icons: viewer.drawn.icons,
  };
}

const BLENDED_MS = 400; // longer than a level is blended into another

// A few frames after the levels of detail that the view needs are there.
async function drawnWhole(viewer) {
  await frames(2);
  await viewer.levelsSettled();
  await new Promise((resolve) => setTimeout(resolve, BLENDED_MS));
  await frames(3);
}

// The triangles of all models in a frame, their shadows' too, and what is loaded of them.
async function modelCosts(viewer) {
  const { gpu } = viewer.models ?? {};
  if (gpu?.triangles === undefined) return {};
  const [triangles, drawn] = [gpu.triangles, viewer.framesDrawn];
  await frames(4);
  return {
    triangles: Math.round((gpu.triangles - triangles) / (viewer.framesDrawn - drawn)),
    modelBytes: gpu.modelBytes,
    levels: viewer.levelStats && { ...viewer.levelStats },
  };
}

// The shot's bench again with each switch in `without` off in turn.
async function benchWithout(viewer, without, bench) {
  const results = [];
  for (const names of without)
    results.push(
      await withSwitchedOff(viewer, names, async () => {
        await frames(3);
        return { off: names.join("+") || "none", ...drawnCounts(viewer), bench: await bench() };
      }),
    );
  return results;
}

// The shot pictured and benched again with each set of candidates on.
async function tryCandidates(viewer, tries, bench, pictureWidth) {
  const results = [];
  for (const names of tries)
    results.push(
      await withCandidatesOn(viewer, names, async () => {
        await drawnWhole(viewer);
        const image = await viewer.readCanvas({ classes: names.includes("classes") });
        return {
          on: names.join("+") || "none",
          ...drawnCounts(viewer),
          ...(await modelCosts(viewer)),
          bench: bench ? await bench() : null,
          png: await pngDataUrl(image, pictureWidth ?? image.width),
        };
      }),
    );
  return results;
}

async function takeShot(viewer, shot, { bench, without, tries, pictureWidth }) {
  if (!look(viewer, shot)) return { name: shot.name, error: `no unit ${shot.unit} in the frame` };
  await drawnWhole(viewer);
  const image = await viewer.readCanvas();
  const drawn = { ...drawnCounts(viewer), ...(await modelCosts(viewer)) };
  const benchResult = bench ? await bench() : null;
  const benchWithoutResult =
    bench && without.length > 0 ? await benchWithout(viewer, without, bench) : null;
  return {
    name: shot.name,
    ...drawn,
    bench: benchResult,
    benchWithout: benchWithoutResult,
    tries: tries.length > 0 ? await tryCandidates(viewer, tries, bench, pictureWidth) : null,
    png: await pngDataUrl(image, pictureWidth ?? image.width),
  };
}

// Each shot, or with explosions placed each at each age.
async function takeShots(viewer, shots, how, blasts, ages) {
  const taken = [];
  if (!blasts) for (const shot of shots) taken.push(await takeShot(viewer, shot, how));
  for (const age of blasts ? parseAges(ages) : []) {
    await blasts.goTo(age);
    for (const shot of shots)
      taken.push(await takeShot(viewer, { ...shot, name: `${shot.name}-a${age}` }, how));
  }
  return taken;
}

// The page's quality preset, if it names one (else null).
function qualityOf(params) {
  const name = params.get("quality");
  if (name === null) return null;
  if (!isPreset(name)) throw new Error(`quality: no preset named ${name}`);
  return preset(name);
}

function setOptions(viewer, params) {
  viewer.showPieces = params.get("pieces") !== "0";
  viewer.showShots = params.get("shots") !== "0";
  viewer.showFeatures = params.get("features") !== "0";
  viewer.showBars = params.get("bars") !== "0";
  viewer.showIcons = params.get("icons") !== "0";
  viewer.showBuilds = params.get("builds") !== "0";
  viewer.showUnits = params.get("units") !== "0";
  if (params.has("iconscale")) viewer.iconRule = { scale: Number(params.get("iconscale")) };
}

// How the WebGL2 backend uploads its instances: sub (bufferSubData into
// the storage in use) or orphan (new storage each frame, its default).
async function setGlUpload(mode) {
  if (mode !== "sub" && mode !== "orphan") throw new Error(`glupload=${mode}: sub or orphan`);
  const { uploads } = await import("../../../../renderer/ts/webgl2/dist/index.js");
  uploads.mode = mode;
}

// The trails as playing through the earlier dumps would have laid them.
async function layEarlierTrails(viewer, urls) {
  if (!urls) return;
  const blocks = await Promise.all(urls.split(",").map((url) => fetchGunzipped(url)));
  viewer.layTrailsThrough(blocks.map((block) => new InterfaceReader(block.buffer, 0)));
  await frames(2);
}

// The finer models published in a content store at `base` (null: none), before the game's files.
async function withPublished(base, viewer, assets) {
  if (base === null) return assets;
  const finer = finerModels(fetch, base);
  await finer.qualityIs("ultra", viewer);
  return withFinerModels(assets, finer);
}

export async function runDumpView(canvas, params) {
  canvas.style.width = `${Number(params.get("width") ?? 1200)}px`;
  canvas.style.height = `${Number(params.get("height") ?? 640)}px`;
  sizeCanvas(canvas, params);
  const block = await fetchGunzipped(params.get("block"));
  const minimap = await fetchGunzipped(params.get("minimap"));
  const reader = new InterfaceReader(block.buffer, 0);
  placeShots(block.buffer, reader, params.getAll("place"));
  const quality = qualityOf(params);
  const samples = Number(params.get("msaa") ?? quality?.samples ?? 1);
  const renderer = rendererSetting(params.get("renderer"));
  if (params.has("glupload")) await setGlUpload(params.get("glupload"));
  const { viewer, adapter, gpu, gpuErrors, choice } = await createViewer(canvas, reader, {
    samples,
    renderer,
  });
  setOptions(viewer, params);
  if (params.has("waterlook")) viewer.setWaterLook(parseWaterLook(params.get("waterlook")));
  if (quality) viewer.setQuality(quality);
  if (params.get("shadows") === "0") viewer.setQuality({ ...viewer.quality, shadows: "none" });
  if (params.get("projectilemodels") === "0")
    viewer.setQuality({ ...viewer.quality, projectileModelPixels: Number.POSITIVE_INFINITY });
  viewer.setMapTexture(minimapTexture(minimapLevels(minimap), viewer.supportsBc, decodeBc1));
  const sources = await phoneSources(
    viewer,
    params,
    await dumpSources({
      content: params.get("content") ?? "/content",
      game: params.get("game"),
      mapfiles: params.get("mapfiles"),
    }),
  );
  const { map } = sources;
  const overlay = params.has("overlay")
    ? await withOverlay(params.get("overlay"), sources.read)
    : null;
  const read = overlay?.read ?? sources.read;
  const preview =
    overlay && params.get("previews") === "1" ? overlayPreviews(read, overlay.used) : undefined;
  const levels = overlay ? await overlayLevels(params.get("overlay")) : undefined;
  const ground = await dumpGround(viewer, map, {
    ground: params.get("ground") !== "0",
    phoneTiles: sources.phoneTiles,
    specular: params.get("specular") !== "0",
  }).catch((e) => ({ error: `${e}` }));
  const normals = params.get("normals") === "1" || viewer.quality.effects.normalMaps;
  if (params.get("models") !== "0")
    viewer.enableModels(
      {
        ...(await withPublished(
          params.get("finer"),
          viewer,
          modelAssets(read, { bc: viewer.supportsBc, preview }),
        )),
        levels,
      },
      { normals },
    );
  if (viewer.showIcons) viewer.enableIcons(iconAssets(read));
  if (params.get("craters") !== "0")
    await viewer.enableCraters(decalAssets(read, { bc: viewer.supportsBc }));
  if (params.get("jets") !== "0") viewer.enableJets(JET_TABLE);
  if (params.get("orbs") !== "0") viewer.enableOrbs(ORB_TABLE);
  if (params.get("wakes") !== "0") viewer.enableWakes(WAKE_TABLE);
  if (params.get("weapons") !== "0") viewer.enableWeaponEffects(WEAPON_TABLE);
  if (params.get("wrecks") !== "0") viewer.enableWreckPlates(WRECK_TABLE);
  if (params.get("plates") !== "0")
    await viewer.enableGroundPlates(decalAssets(read, { bc: viewer.supportsBc }), PLATE_TABLE);
  await frames(3);
  await viewer.modelsSettled();
  await viewer.iconsSettled();
  await layEarlierTrails(viewer, params.get("trailsfrom"));
  viewer.setUnitStates(unitStates(params.get("states"), viewer.units.ids()));
  if (params.get("unitbars") === "1")
    viewer.setUnitBars(unitBars(viewer.units.ids(), viewer.units.frame));
  if (params.get("unitmarks") === "1") viewer.setUnitMarks(unitMarks(viewer.units.ids()));
  await viewer.iconsSettled();
  const benchFrames = Number(params.get("bench") ?? 0);
  const pulse = params.get("pulse") === "1" ? new FramePulse(block.buffer, 0) : null;
  const beforeFrame = pulse ? () => pulse.pulse() : undefined;
  const bench = benchFrames > 0 ? () => viewer.benchmark(benchFrames, beforeFrame) : null;
  const without = parseWithout(params.get("without"));
  const tries = parseCandidates(params.get("try"));
  const hud = startHud(canvas, viewer, params, { read });
  const warmup = Number(params.get("warmup") ?? 0);
  if (warmup > 0) await viewer.benchmark(warmup, beforeFrame);
  const pictureWidth = params.has("picture") ? Number(params.get("picture")) : null;
  const blasts = placedBlasts(block.buffer, reader, viewer, params, nextFrame);
  const how = { bench, without, tries, pictureWidth };
  const filmed = Number(params.get("film") ?? 0);
  if (filmed > 0) look(viewer, parseShots(params)[0]);
  const films = filmed > 0 ? await filmBlasts(viewer, blasts, tries, filmed, frames) : null;
  const shots = films
    ? []
    : await takeShots(viewer, parseShots(params), how, blasts, params.get("ages"));
  if (hud) {
    hud.update();
    await frames(10);
  }
  viewer.stop();
  return {
    adapter,
    gpu,
    gpuErrors,
    devicePixelRatio,
    canvas: [canvas.width, canvas.height],
    frame: viewer.units.frame,
    units: viewer.units.count,
    quality: { ...viewer.quality, samples: viewer.samples },
    // whether multisampled attachments can stay in tile memory (no GPU memory)
    transientAttachments:
      globalThis.GPUTextureUsage !== undefined && "TRANSIENT_ATTACHMENT" in GPUTextureUsage,
    renderer: { name: viewer.caps.name, message: choice.message },
    models: modelSummary(viewer),
    overlay: overlay && [...overlay.used],
    icons: { loaded: viewer.iconCells, failed: viewer.iconsFailed },
    ground,
    hud: hud && { minimapFrames: hud.stats.minimapUpdates() },
    pulse: pulse && {
      pieceUnits: pulse.pieceUnits.length,
      projectileSlots: pulse.projectileSlots.length,
    },
    shots,
    films,
  };
}
