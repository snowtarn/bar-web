// A dump drawn by the renderer on its WebGPU backend and on its
// WebGL2 backend (two Viewers, the same frame builder), along the conformance
// camera path, each WebGL2 picture compared with the WebGPU one within the
// suite's tolerance, with the same passes switched on on both; with classes=1
// also each view's class pictures (what every pixel is) compared exactly.
// Each WebGL2 picture is compared with the adapter's conformance golden too,
// for reference. Then frame times of both.
//   dump=NAME          tests/fixtures/conformance/NAME (default cbb8), or
//   block=URL, minimap=URL, game=NAME   another dump (scripts/renderer-page.sh webgl2 --prefix)
//   content=P, mapfiles=P   as conformance.mjs
//   passes=A-B-...     what is drawn beyond the ground (the minimap) and the units' models,
//                      boxes and markers (default: all): ground (its textures), features,
//                      icons, shots, bars, builds, rings (a few units selected), minimap
//                      (shown at the top left), fog (a dump's team view, else nothing)
//   quality=P          the preset both draw with (default medium; low, medium, high)
//   classes=1          compare the class pictures too
//   bench=N            frames per benchmark (default 120; 0: none); benches=A-B the views benched
//   pictures=0         no pictures in the result
//   gpu=0              draw with WebGL2 only (a browser without WebGPU): pictures and benches

import { fetchGunzipped } from "../../../../pages/player/data/gzip.mjs";
import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import { iconAssets, modelAssets } from "../../../../pages/player/viewer/model-assets.mjs";
import { nextFrame } from "../../../../pages/player/viewer/waits.mjs";
import { minimapLevels } from "../../../../pages/player/watch/minimap-file.mjs";
import { decodeBc1 } from "../../../../renderer/ts/assets/dist/index.js";
import { InterfaceReader, isPreset, preset } from "../../../../renderer/ts/scene/dist/index.js";
import { CAMERA_PATH } from "../conformance/camera-path.mjs";
import { compareImages, TOLERANCE, withinTolerance } from "../conformance/compare.mjs";
import { look } from "../conformance/conformance.mjs";
import { goldensFor } from "../conformance/goldens.mjs";
import { dumpGround, dumpSources } from "../dump-sources.mjs";
import { pngDataUrl } from "../viewer/snapshot.mjs";
import { classesAgree, passesOf, sameCamera } from "./webgl2-model.mjs";

const FIXTURES = new URL("../../../fixtures/conformance/", import.meta.url);
const MINIMAP_PLACE = { x: 8, y: 8, width: 160, height: 160 };
const SELECTED = 12; // units selected when rings are drawn

async function frames(n) {
  for (let i = 0; i < n; i++) await nextFrame();
}

// The dump's blocks (one per renderer: each writes its camera into its own), minimap and meta.
async function loadDump(params) {
  const block = params.get("block");
  if (block) {
    const fetchBlock = () => fetchGunzipped(new URL(block, location.href));
    return {
      meta: { game: params.get("game") },
      minimap: minimapLevels(await fetchGunzipped(new URL(params.get("minimap"), location.href))),
      blocks: [await fetchBlock(), await fetchBlock()],
      fixture: false,
    };
  }
  const name = params.get("dump") ?? "cbb8";
  const meta = await (await fetch(new URL(`${name}.json`, FIXTURES))).json();
  const minimap = minimapLevels(await fetchGunzipped(new URL(`${name}.minimap.gz`, FIXTURES)));
  const fetchBlock = () => fetchGunzipped(new URL(`${name}.block.gz`, FIXTURES));
  return { meta, minimap, blocks: [await fetchBlock(), await fetchBlock()], fixture: true };
}

// One side: a viewer on `renderer`, drawing what `passes` says, with models (and icons).
async function side(renderer, canvas, block, setup) {
  const reader = new InterfaceReader(block.buffer, 0);
  const { passes, quality, minimap, sources } = setup;
  const started = performance.now();
  const created = await createViewer(canvas, reader, { renderer, samples: quality.samples });
  const { viewer } = created;
  const firstFrameMs = performance.now() - started;
  Object.assign(viewer, {
    showShots: passes.has("shots"),
    showFeatures: passes.has("features"),
    showBars: passes.has("bars"),
    showIcons: passes.has("icons"),
    showBuilds: passes.has("builds"),
  });
  viewer.setQuality(quality);
  viewer.setMapTexture(minimapTexture(minimap, viewer.supportsBc, decodeBc1));
  const ground = passes.has("ground")
    ? await dumpGround(viewer, sources.map).catch((e) => ({ error: `${e}` }))
    : { skipped: "not in passes" };
  viewer.enableModels(modelAssets(sources.read, { bc: viewer.supportsBc }), {
    normals: quality.effects.normalMaps,
  });
  if (passes.has("icons")) viewer.enableIcons(iconAssets(sources.read));
  await frames(3);
  await viewer.modelsSettled();
  await viewer.iconsSettled();
  if (passes.has("rings"))
    viewer.setSelection(Array.from({ length: SELECTED }, (_, i) => viewer.units.id(i)));
  if (passes.has("minimap")) viewer.setMinimapPlace(MINIMAP_PLACE);
  await frames(5);
  return { ...created, reader, ground, firstFrameMs };
}

function round(comparison) {
  const r = (x) => Math.round(x * 10000) / 10000;
  return comparison.sizeMismatch
    ? comparison
    : {
        meanDifference: r(comparison.meanDifference),
        differingShare: r(comparison.differingShare),
      };
}

// A read-back (padded rows, maybe BGRA) as compareImages takes a golden.
function asGolden(image) {
  const data = new Uint8Array(image.width * image.height * 4);
  const [ri, bi] = image.bgra ? [2, 0] : [0, 2];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const from = y * image.bytesPerRow + x * 4;
      const to = (y * image.width + x) * 4;
      data.set([image.bytes[from + ri], image.bytes[from + 1], image.bytes[from + bi], 255], to);
    }
  return { data, width: image.width, height: image.height };
}

async function decodePng(url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  const options = { colorSpaceConversion: "none", premultiplyAlpha: "none" };
  const bitmap = await createImageBitmap(await response.blob(), options);
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

// Both sides looking at `view`, the frame read back (with options) from each.
async function readBoth(view, gpu, gl, options = {}) {
  look(gpu.viewer, view, gpu.reader);
  sameCamera(gpu.viewer.camera, gl.viewer.camera);
  await frames(3);
  return [await gpu.viewer.readCanvas(options), await gl.viewer.readCanvas(options)];
}

async function drawView(view, gpu, gl, settings) {
  const [webgpu, webgl2] = await readBoth(view, gpu, gl);
  const against = compareImages(webgl2, asGolden(webgpu));
  const row = {
    name: view.name,
    models: gl.viewer.drawn.models,
    webgpuModels: gpu.viewer.drawn.models,
    icons: gl.viewer.drawn.icons,
    againstWebGpu: round(against),
    pass: withinTolerance(against),
    passViewTolerance: withinTolerance(against, view.tolerance),
  };
  if (settings.goldens) {
    const url = new URL(`goldens/${settings.goldens}/${view.name}.png`, FIXTURES);
    const golden = await decodePng(url);
    row.againstGolden = golden ? round(compareImages(webgl2, golden)) : null;
  }
  if (settings.classes) {
    const [a, b] = await readBoth(view, gpu, gl, { classes: true });
    row.classes = classesAgree(asGolden(a), asGolden(b));
  }
  if (settings.pictures) {
    row.webgpuPng = await pngDataUrl(webgpu, webgpu.width);
    row.webgl2Png = await pngDataUrl(webgl2, webgl2.width);
  }
  return row;
}

const ms = (x) => (x === null || x === undefined ? null : Math.round(x * 1000) / 1000);

function benchSummary(b) {
  return {
    meanMs: ms(b.meanMs),
    p50Ms: ms(b.p50Ms),
    cpuMeanMs: ms(b.cpu?.meanMs),
    throughputMs: ms(b.throughputMs),
    gpuMs: ms(b.gpu?.meanMs),
    gpuInFlightMs: ms(b.gpuInFlight?.meanMs),
  };
}

async function bench(view, gpu, gl, n) {
  look(gpu.viewer, view, gpu.reader);
  sameCamera(gpu.viewer.camera, gl.viewer.camera);
  await frames(3);
  const webgl2 = await gl.viewer.benchmark(n);
  const webgpu = await gpu.viewer.benchmark(n);
  return {
    name: view.name,
    terrainTriangles: 2 * gpu.viewer.drawn.terrainCells,
    webgl2: benchSummary(webgl2),
    webgpu: benchSummary(webgpu),
  };
}

function glInfo(viewer) {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const info = {
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    s3tc: viewer.supportsBc,
    etc: gl.getExtension("WEBGL_compressed_texture_etc") !== null,
    astc: gl.getExtension("WEBGL_compressed_texture_astc") !== null,
    timerQuery: viewer.caps.timestamps,
    samples: viewer.caps.samples,
    maxTextureSize: viewer.maxTextureSize,
  };
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return info;
}

function settingsOf(params, dump) {
  const name = params.get("quality") ?? "medium";
  if (!isPreset(name)) throw new Error(`quality=${name} is not a preset`);
  return {
    passes: passesOf(params.get("passes")),
    quality: preset(name),
    classes: params.get("classes") === "1",
    pictures: params.get("pictures") !== "0",
    bench: Number(params.get("bench") ?? 120),
    benches: (params.get("benches") ?? "overview-unit-pieces").split("-"),
    fixture: dump.fixture,
  };
}

async function compareAll(params, dump, sources) {
  const settings = settingsOf(params, dump);
  const setup = { ...settings, minimap: dump.minimap, sources };
  const [gpuCanvas, glCanvas] = ["webgpu", "webgl2"].map((id) => document.getElementById(id));
  const gpu = await side("webgpu", gpuCanvas, dump.blocks[0], setup);
  const gl = await side("webgl2", glCanvas, dump.blocks[1], setup);
  settings.goldens =
    settings.fixture && settings.passes.size === passesOf(null).size
      ? goldensFor(gpu.adapter)
      : null;
  const views = [];
  for (const view of CAMERA_PATH) views.push(await drawView(view, gpu, gl, settings));
  const benches = [];
  if (settings.bench > 0)
    for (const view of CAMERA_PATH.filter((v) => settings.benches.includes(v.name)))
      benches.push(await bench(view, gpu, gl, settings.bench));
  for (const s of [gpu, gl]) s.viewer.stop();
  return {
    adapter: gpu.adapter,
    webgl2: { adapter: gl.adapter, ...glInfo(gl.viewer) },
    passes: [...settings.passes],
    quality: params.get("quality") ?? "medium",
    glFirstFrameMs: Math.round(gl.firstFrameMs * 10) / 10,
    ground: { webgpu: gpu.ground, webgl2: gl.ground },
    glModels: gl.viewer.models?.gpu ?? null,
    canvas: [glCanvas.width, glCanvas.height],
    units: gl.viewer.units.count,
    views,
    benches,
    gpuErrors: gpu.gpuErrors,
  };
}

// WebGL2 alone (a browser without WebGPU): the views drawn, timed, pictured.
async function webGl2Only(params, dump, sources) {
  const settings = settingsOf(params, dump);
  const canvas = document.getElementById("webgl2");
  const gl = await side("webgl2", canvas, dump.blocks[1], {
    ...settings,
    minimap: dump.minimap,
    sources,
  });
  const views = [];
  for (const view of CAMERA_PATH) {
    look(gl.viewer, view, gl.reader);
    await frames(3);
    const image = await gl.viewer.readCanvas();
    const row = { name: view.name, png: await pngDataUrl(image, image.width) };
    if (settings.bench > 0) row.bench = benchSummary(await gl.viewer.benchmark(settings.bench));
    views.push(row);
  }
  gl.viewer.stop();
  return { webgl2: { adapter: gl.adapter, ...glInfo(gl.viewer) }, views };
}

export async function runComparison(params) {
  const dump = await loadDump(params);
  const sources = await dumpSources({
    content: params.get("content") ?? "/content",
    game: dump.meta.game,
    mapfiles: params.get("mapfiles"),
  });
  if (params.get("gpu") === "0") return webGl2Only(params, dump, sources);
  const result = await compareAll(params, dump, sources);
  const failed = result.views.filter((v) => !v.pass).map((v) => v.name);
  const problems = [
    ...failed.map((n) => `${n}: WebGL2 differs from WebGPU beyond the tolerance`),
    ...result.gpuErrors,
  ];
  if (problems.length > 0) result.error = problems.join("; ");
  result.tolerance = TOLERANCE;
  return result;
}
