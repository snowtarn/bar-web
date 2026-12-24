// The conformance suite, started: a dumped frame of a replay (a compact copy of
// the render interface block and the map's minimap, made by the viewer's
// capture=F) drawn along a fixed camera path and compared with stored golden
// images, within a tolerance. No engine runs: any renderer that reads the
// interface can be held to the same frames.
//   dump=NAME    tests/fixtures/conformance/NAME.block.gz and NAME.minimap.gz, and
//                NAME.json ({game}: the game whose unit models the frame is drawn with)
//   content=P    URL path of a content directory in BAR's layout holding that game
//                (default /content; scripts/renderer-page.sh conformance links the local one);
//                the models are read from there, never stored with the tests
//   models=0     draw boxes in place of models
//   pieces=0     draw the models in their rest pose (the "pieces" view must then fail)
//   shots=0      draw no projectiles or effects (the "battle" view must then fail)
//   projectilemodels=0  projectiles as streaks alone (the "projectile" view must then fail)
//   features=0   draw no features (the "field" view must then fail)
//   bars=0       draw no health bars (the "damaged" view must then fail)
//   icons=0      draw far units as markers, not their icons (the "overview" views must then fail)
//   builds=0     draw no nano streams
//   orders=0     draw no orders (the "orders" view must then fail); the view
//                selects the units of NAME-orders.json, whose queues the page answers
//                orders requests with (orders-responder.mjs)
//   mapfiles=P   URL path of the map's extracted files (NAME.json's map; renderer-page.sh conformance links
//                them): rocks and other map features, and the ground's textures, are read there
//   ground=0     draw the ground as the minimap alone
//   (the last view, ground-plain, loads the ground again without the specular texture)
//   update=1     report the frames as new goldens instead of comparing
//   renderer=R   webgpu or webgl2 to force one (default: auto); each renderer
//                and adapter has its own goldens (goldens.mjs)
//   textures=T   decode: BC textures decoded as without BC; astc or etc2: the phone set's variants (phone=URL, renderer-page.sh conformance
//                --phone) in place of the originals; the views then differ from the
//                goldens by the variants' error, which the report states
//   churn=N      instead: N viewers made and disposed in turn on one device (churn.mjs)
//   ratio=N      the page's pixel ratio, whatever the browser's zoom (a retina screen's goldens: 2)
//   pictures=1   also report each view's picture when comparing
//   texsize=S    with textures=: the variants' full (default) or half size

import { fetchGunzipped } from "../../../../pages/player/data/gzip.mjs";
import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import {
  iconAssets,
  modelAssets,
  modelSummary,
} from "../../../../pages/player/viewer/model-assets.mjs";
import { nextFrame } from "../../../../pages/player/viewer/waits.mjs";
import { minimapLevels } from "../../../../pages/player/watch/minimap-file.mjs";
import { decodeBc1 } from "../../../../renderer/ts/assets/dist/index.js";
import {
  InterfaceReader,
  PieceCopy,
  rendererSetting,
} from "../../../../renderer/ts/scene/dist/index.js";
import { dumpGround, dumpSources, phoneSources } from "../dump-sources.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { battleSpot, fieldSpot } from "../viewer/views.mjs";
import { CAMERA_PATH, cameraFor } from "./camera-path.mjs";
import { compareImages, TOLERANCE, withinTolerance } from "./compare.mjs";
import { goldensFor } from "./goldens.mjs";
import { ordersResponder } from "./orders-responder.mjs";

const FIXTURES = new URL("../../../fixtures/conformance/", import.meta.url);

// Draws the frame's units as the game's models (and far ones as its icons),
// from the content directory, and features from the game's or the map's files.
async function loadModels(viewer, read, icons, bc) {
  viewer.enableModels(modelAssets(read, { bc }));
  if (icons) viewer.enableIcons(iconAssets(read));
  await frames(3); // the first frame asks for the models and icons
  await viewer.modelsSettled();
  await viewer.iconsSettled();
  return modelSummary(viewer);
}

async function decodePng(url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  const options = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  const bitmap = await createImageBitmap(await response.blob(), options);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

// The frame's unit (index among the live units) with the most pieces turned away from
// the rest pose, by its piece records; 0 if none is.
function mostPosedUnit(viewer, reader) {
  const copy = new PieceCopy();
  let best = 0;
  let bestTurned = 0;
  for (let i = 0; i < viewer.units.count; i++) {
    if (!reader.readPieces(viewer.units.id(i), copy)) continue;
    let turned = 0;
    for (let p = 0; p < copy.count; p++) {
      const w = p * 4;
      if (copy.words[w + 1] >>> 16 || copy.words[w + 2]) turned++; // any angle not 0
    }
    if (turned > bestTurned) [best, bestTurned] = [i, turned];
  }
  return best;
}

// The frame's finished unit (index among the live units) with the least health; 0 if none is damaged.
function mostDamagedUnit(viewer) {
  let best = 0;
  let least = 1;
  const { units } = viewer;
  for (let i = 0; i < units.count; i++) {
    const id = units.id(i);
    const health = units.health(id);
    if (units.built(id) >= 1 && health < least) [best, least] = [i, health];
  }
  return best;
}

// Where the frame's fighting is (the map's centre if no projectile is in flight).
function battleCentre(viewer, size) {
  const spot = battleSpot(viewer.liveShots(viewer.drawnFrame()));
  return spot ? [spot.x, spot.y, spot.z] : [size.width / 2, 0, size.height / 2];
}

// Where the frame's wrecks are (the map's centre if there are no features).
function fieldCentre(viewer, size) {
  const spot = fieldSpot(viewer);
  return spot ? [spot.x, spot.y, spot.z] : [size.width / 2, 0, size.height / 2];
}

// Where a projectile is drawn as its weapon's model (the map's centre if none is).
function projectileCentre(viewer, size) {
  return viewer.liveModelShots(viewer.drawnFrame())[0] ?? [size.width / 2, 0, size.height / 2];
}

// The position [x, y, z] of the live unit at `index`.
function unitPosition(viewer, index) {
  return viewer.units.position(viewer.units.id(index));
}

// The units of the dump's queues (NAME-orders.json), the longest
// queue's first, or null; while given, every animation frame answers the
// renderer's orders requests from them.
async function answerOrders(dump, buffer) {
  const response = await fetch(new URL(`${dump}-orders.json`, FIXTURES));
  if (!response.ok) return null;
  const fixture = await response.json();
  const respond = ordersResponder(buffer, fixture);
  const loop = () => {
    respond();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  // the unit with the longest queue first: the view looks at it
  const length = (id) => fixture.units[id].commands.length;
  return Object.keys(fixture.units)
    .map(Number)
    .sort((a, b) => length(b) - length(a));
}

export function look(viewer, view, reader) {
  const s = reader.squareSize;
  const size = { width: (reader.heightmapWidth - 1) * s, height: (reader.heightmapHeight - 1) * s };
  const unitAt = (i) => {
    if (i === "battle") return battleCentre(viewer, size);
    if (i === "field") return fieldCentre(viewer, size);
    if (i === "projectile") return projectileCentre(viewer, size);
    if (i === "orders") return viewer.units.position(viewer.selection[0] ?? viewer.units.id(0));
    if (i === "damaged") return unitPosition(viewer, mostDamagedUnit(viewer));
    return unitPosition(viewer, i === "posed" ? mostPosedUnit(viewer, reader) : i);
  };
  const camera = cameraFor(view, size, unitAt);
  viewer.camera.grounded = !view.aloft;
  viewer.camera.target.set(camera.target);
  Object.assign(viewer.camera, { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance });
}

async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
}

// The orders' pictures are asked for once their orders are drawn.
async function picturesDrawn(viewer) {
  await viewer.iconsSettled();
  await frames(3);
}

async function drawPath(viewer, reader, goldens, update, pictures, orderUnits, plainGround) {
  const views = [];
  for (const view of CAMERA_PATH) {
    if (view.plain) await plainGround();
    const orders = view.unit === "orders";
    viewer.setSelection(orders ? (orderUnits ?? []) : []);
    look(viewer, view, reader);
    await frames(orders ? 30 : 3); // the selected units' orders, asked and answered
    if (orders) await picturesDrawn(viewer);
    const image = await viewer.readCanvas();
    const icons = viewer.drawn.icons;
    if (update) {
      views.push({ name: view.name, icons, png: await pngDataUrl(image, image.width) });
      continue;
    }
    const golden = await decodePng(new URL(`goldens/${goldens}/${view.name}.png`, FIXTURES));
    const comparison = golden ? compareImages(image, golden) : { missing: true };
    views.push({
      name: view.name,
      ...(pictures ? { png: await pngDataUrl(image, image.width) } : {}),
      icons,
      ...comparison,
      pass: golden !== null && withinTolerance(comparison, view.tolerance),
    });
  }
  return views;
}

// Icons, names and the canvas's size all follow the page's pixel ratio, which a zoom changes.
function fixPixelRatio(ratio) {
  Object.defineProperty(globalThis, "devicePixelRatio", { value: ratio });
}

export async function runConformance(canvas, params) {
  if (params.has("ratio")) fixPixelRatio(Number(params.get("ratio")));
  const dump = params.get("dump") ?? "cbb8";
  const update = params.get("update") === "1";
  const block = await fetchGunzipped(new URL(`${dump}.block.gz`, FIXTURES));
  const minimap = await fetchGunzipped(new URL(`${dump}.minimap.gz`, FIXTURES));
  const meta = await (await fetch(new URL(`${dump}.json`, FIXTURES))).json();
  const reader = new InterfaceReader(block.buffer, 0);
  const renderer = rendererSetting(params.get("renderer"));
  const { viewer, adapter, gpu, gpuErrors } = await createViewer(canvas, reader, { renderer });
  viewer.showPieces = params.get("pieces") !== "0";
  viewer.showShots = params.get("shots") !== "0";
  viewer.showFeatures = params.get("features") !== "0";
  viewer.showBars = params.get("bars") !== "0";
  viewer.showIcons = params.get("icons") !== "0";
  viewer.showBuilds = params.get("builds") !== "0";
  viewer.showOrders = params.get("orders") !== "0";
  const orderUnits = await answerOrders(dump, block.buffer);
  if (params.get("projectilemodels") === "0")
    viewer.setQuality({ ...viewer.quality, projectileModelPixels: Number.POSITIVE_INFINITY });
  const bc = viewer.supportsBc && params.get("textures") !== "decode";
  viewer.setMapTexture(minimapTexture(minimapLevels(minimap), bc, decodeBc1));
  const sources = await phoneSources(
    viewer,
    params,
    await dumpSources({
      content: params.get("content") ?? "/content",
      game: meta.game,
      mapfiles: params.get("mapfiles"),
    }),
  );
  const groundOptions = {
    ground: params.get("ground") !== "0",
    phoneTiles: sources.phoneTiles,
    bc,
  };
  const ground = await dumpGround(viewer, sources.map, groundOptions).catch((e) => ({
    error: `${e}`,
  }));
  const plainGround = () => dumpGround(viewer, sources.map, { ...groundOptions, specular: false });
  const models =
    params.get("models") === "0"
      ? null
      : await loadModels(viewer, sources.read, viewer.showIcons, bc);
  await frames(5);
  const goldens = goldensFor(adapter);
  const views = await drawPath(
    viewer,
    reader,
    goldens,
    update,
    params.get("pictures") === "1",
    orderUnits,
    plainGround,
  );
  viewer.stop();
  const failed = views.filter((v) => !update && !v.pass).map((v) => v.name);
  const result = {
    dump,
    adapter,
    gpu,
    goldens,
    update,
    tolerance: TOLERANCE,
    canvas: [canvas.width, canvas.height],
    frame: viewer.units.frame,
    units: viewer.units.count,
    shots: { ...viewer.shotStats },
    features: {
      live: viewer.features.count,
      drawn: viewer.drawn.featureModels + viewer.drawn.featureShapes,
    },
    bars: viewer.drawn.bars,
    icons: {
      drawn: viewer.drawn.icons,
      failed: viewer.iconsFailed,
      cells: viewer.iconCells,
    },
    models,
    ground,
    textures: sources.phone ?? null,
    views,
    gpuErrors,
  };
  // Units' models come from the game; features' from the game or the map's
  // archive, which is read when the script gives its files (mapfiles=).
  const modelFailures = viewer.models?.loader.failed ?? [];
  const keyBase = viewer.models?.featureKeyBase ?? 0;
  const unitFailures = modelFailures.filter((f) => f.def < keyBase);
  result.featureModelsMissing = modelFailures
    .filter((f) => f.def >= keyBase)
    .map((f) => ({ ...f, name: viewer.featureDefs[f.def - keyBase]?.name }));
  const modelProblems = [
    ...(unitFailures.length > 0 ? [`${unitFailures.length} unit models failed`] : []),
    ...(sources.map && result.featureModelsMissing.length > 0
      ? [`${result.featureModelsMissing.length} feature models failed with the map's files`]
      : []),
    ...(ground.error ? [`ground: ${ground.error}`] : []),
  ];
  const problems = [...failed.map((n) => `${n} differs from its golden`), ...modelProblems];
  if (problems.length > 0 || gpuErrors.length > 0)
    result.error = [...problems, ...gpuErrors].join("; ");
  return result;
}
