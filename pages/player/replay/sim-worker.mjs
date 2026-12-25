// The simulation worker: brings the game files into OPFS, starts the wasm engine (its main()
// runs on a pthread of this worker) and reports progress and the verified result (docs/engine-port.md).
// With only a manifest, every file and the expected checksums come from it. With a replay link as
// well, the replay, its game and map come from a content source (sources.mjs).
// Messages from the page, {manifest, ...}:
//   arch           wasm64 (default) or wasm32
//   replay, source the replay link and its content source: {kind: "http", base},
//                  {kind: "folder", handle}, {kind: "files", files} or {kind: "opfs", path}
//   api            the replay API's address (tests)
//   luaUI          the LuaUI mode (luaui-mode.mjs)
//   workers        the engine's thread count
//   skirmish       true: a live game against SimpleAI on the replay's game and map
//   setup          a skirmish setup: that game, no replay at all
//   spectate       the relay's game socket; with play: true as a player; handover: {script, battle}
//   defaultSettings  engine settings the manifest's own override key by key
//   memoryCensus   true: count the workers this worker makes (memory/census.mjs)
//   warm           true: only download what such a run would, answer {done: {warmed}}
// Messages to the page: {phase}, {log: [lines]}, {progress}, {line: "lost" | "back"} (line.mjs),
// {done: result}, {error, step, file, reason} (load-error.mjs), {news: port}, on which the
// helper tells its downloads, and {engine: {memory, renderInterface, gameFiles}} once the engine
// runs.

import { checkSplat } from "../../../engine/wasm/node/splat-check.mjs";
import { CACHE_NAME } from "../../shared/content-store/cache-layout.mjs";
import { holdItems } from "../../shared/content-store/content-items.mjs";
import { heldInMemory } from "../../shared/content-store/storage-root.mjs";
import { ownOrigin } from "../../shared/own-address.mjs";
import { WASM32, WASM64 } from "../../ui/engine-support.mjs";
import { configWatcher } from "../barui/config-watch.mjs";
import { startScript } from "../data/demo.mjs";
import { gunzip } from "../data/gzip.mjs";
import { packagePath, parseSdp } from "../data/rapid.mjs";
import { censusOf, installCensus } from "../memory/census.mjs";
import { HOST_PORT, startScriptOf } from "../skirmish/setup.mjs";
import {
  networkClientSettings,
  spectatedGame,
  websocketConfig,
} from "../spectate/worker/network-client.mjs";
import { boundSocket, hostRoom } from "../spectate/worker/room-host.mjs";
import { ARCHIVE_MTIME } from "./archive-cache.mjs";
import { backgroundMode, backgroundPlan } from "./background-plan.mjs";
import { createBlockCache } from "./block-cache.mjs";
import * as engineFs from "./engine-fs.mjs";
import { EngineLogFilter } from "./engine-log-filter.mjs";
import { enginePhaseOf } from "./engine-phase.mjs";
import { errorText } from "./error-text.mjs";
import { fallbackSummary, installFallback } from "./fallback.mjs";
import { fileIndex } from "./game-files.mjs";
import { previewEntries } from "./game-previews.mjs";
import { helperSummary } from "./helper-summary.mjs";
import { createLine } from "./line.mjs";
import { LoadError } from "./load-error.mjs";
import { luaUIReplacement } from "./luaui-mode.mjs";
import { withLuaUIStub } from "./luaui-stub.mjs";
import { downloadBytes, downloadText } from "./memory-store.mjs";
import { archManifest, byMount, cacheEntries, resolvedManifest } from "./mounts.mjs";
import {
  expectedBytes,
  openCache,
  openCached,
  openContent,
  openStore,
  syncFiles,
} from "./opfs-cache.mjs";
import { packPlace } from "./pack-store.mjs";
import { isFetched, isTexture } from "./prefetch.mjs";
import { programAddress, programBytesOf, programLoader } from "./program.mjs";
import { progressReports } from "./progress.mjs";
import { createReadTrace } from "./read-trace.mjs";
import { RepeatSampler } from "./repeat-sampler.mjs";
import {
  CONTENT_MOUNT,
  gameCache,
  gameContent,
  mapEntry,
  replayContent,
  startEntries,
} from "./replay-content.mjs";
import { engineMismatch, requestInfo } from "./replay-link.mjs";
import { demoBlob, skirmishScript, skirmishSetup } from "./skirmish.mjs";
import { directoryAt, entryUrl, fileListSource, folderSource, httpSource } from "./sources.mjs";
import { standIn } from "./stand-in.mjs";
import { missingBytes, withRoom } from "./storage-room.mjs";
import { storeFetch } from "./store-fetch.mjs";
import { createCaller, createShared } from "./sync-bridge.mjs";
import { expectedUntil, LiveSync, simSummary, verify } from "./sync-check.mjs";
import { MODELS_BATCH } from "./warm-up.mjs";
import { workerSettings } from "./workers.mjs";

const PACKAGE_FILE = /^packages\/([0-9a-f]{32})\.sdp$/;
const LOG_FLUSH_MS = 250;
const PROGRESS_MS = 1000;
const CONFIG_MS = 1000;

const pendingLog = [];
let onLogLine = () => {};
const log = (line) => {
  pendingLog.push(line);
  onLogLine(line);
};
// (engine-log-filter.mjs, repeat-sampler.mjs)
const engineLog = new EngineLogFilter();
const repeats = new RepeatSampler();
const logEngine = (line) => {
  const kept = engineLog.accept(line);
  if (kept !== null) pendingLog.push(...repeats.accept(kept));
  onLogLine(line);
};
const flushLog = (counts = repeats.due()) => {
  pendingLog.push(...counts);
  if (pendingLog.length > 0) postMessage({ log: pendingLog.splice(0) });
};
setInterval(() => flushLog(), LOG_FLUSH_MS);

let currentPhase = "starting";
// The time on the wall clock, so that the page can put it on its own clock.
const wallNow = () => performance.timeOrigin + performance.now();
const phase = (name) => {
  currentPhase = name;
  postMessage({ phase: name, at: wallNow() });
};
// A moment inside a phase, not a step of the loading screen.
const mark = (name) => postMessage({ mark: name, at: wallNow() });
const note = (line) => postMessage({ note: line });

const line = createLine({ onState: (state) => postMessage({ line: state }) });

const fetchText = (url) => downloadText(url, { line });
const fetchJson = async (url) => JSON.parse(await fetchText(url));

// The bug is on 64-bit memory only, and wasm32's browser may have no 64-bit memory to check with.
async function requireSplatFix(arch) {
  if (arch === WASM32) return { ok: true, skipped: WASM32 };
  const splat = await checkSplat();
  if (!splat.ok) {
    throw new Error(
      `this browser reads ${splat.value} instead of 0.75 with v128.load32_splat above 4 GiB (V8 Liftoff bug); it would desync`,
    );
  }
  return splat;
}

async function prepareFiles(dir, mounts) {
  const entries = cacheEntries(mounts);
  const download = await syncFiles(dir, entries, {
    line,
    onProgress: progressReports(postMessage, { total: entries.length }),
    onNote: note,
    onPhase: phase,
  });
  phase("mount");
  const started = performance.now();
  const files = byMount(entries, await openCached(dir, entries));
  return { download, mounts: files, openSeconds: (performance.now() - started) / 1000 };
}

// With a game package in the /content mount, the engine gets its archive cache.
async function manifestInputs(manifest) {
  if (!manifest.expected) throw new Error("no replay: the engine's manifest names none of its own");
  const dir = await openCache(CACHE_NAME);
  const [expected, files] = await Promise.all([
    fetchJson(manifest.expected),
    prepareFiles(dir, manifest.mounts),
  ]);
  const inputs = { expected, files, demoFile: manifest.demoFile };
  const content = files.mounts[CONTENT_MOUNT] ?? [];
  const sdp = content.find((f) => PACKAGE_FILE.test(f.name));
  if (!sdp) return inputs;
  const md5 = PACKAGE_FILE.exec(sdp.name)[1];
  const byName = new Map(content.map((f) => [f.name, f.data]));
  const sdpFiles = parseSdp(await gunzip(sdp.data));
  const cache = await gameCache(md5, sdpFiles, (path) => byName.get(path));
  return { ...inputs, sdpFiles, cache, archives: [packageArchive(md5)] };
}

async function openSource(spec, cacheDir) {
  if (spec.kind === "http")
    return httpSource(spec.base, cacheDir, {
      fetchFn: storeFetch(spec),
      line,
      onProgress: progressReports(postMessage),
      onNote: note,
      onPhase: phase,
    });
  if (spec.kind === "folder") return folderSource(spec.handle);
  if (spec.kind === "files") return fileListSource(spec.files);
  if (spec.kind === "opfs")
    return folderSource(await directoryAt(await navigator.storage.getDirectory(), spec.path));
  throw new Error(`unknown content source ${spec.kind}`);
}

async function linkInputs(manifest, request) {
  phase("resolve");
  const info = await requestInfo(request);
  const refusal = engineMismatch(info, manifest.engineVersion);
  if (refusal) return { info, refusal };
  const wanted = { game: info.gameVersion, map: info.map, replay: info };
  const inputs = await sourceInputs(manifest, request.source, wanted, (source, options) =>
    replayContent(source, info, options),
  );
  return { info, ...inputs };
}

function setupInputs(manifest, request, setup = request.setup) {
  return sourceInputs(manifest, request.source, setup, (source, options) =>
    gameContent(source, setup, options),
  );
}

// Game version and map come from the online page's handover.
function spectateInputs(manifest, request) {
  phase("resolve");
  const game = spectatedGame(request.handover?.battle);
  log(`[spectate] ${game.game} on ${game.map.name}`);
  return setupInputs(manifest, request, game);
}

// What the start `wanted` ({game, map, replay?}) still has to download, in bytes.
async function startBytes(sourceSpec, content, wanted) {
  const fetchFn = storeFetch(sourceSpec);
  await holdItems(content, [mapEntry(wanted).path]); // before the lists that tell the rest
  const { all, fetched } = await startEntries(
    httpSource(sourceSpec.base, content, { fetchFn }),
    wanted,
  );
  const withUrl = new Map(all.map((e) => [e, { ...e, url: entryUrl(sourceSpec.base, e) }]));
  const entries = { all: [...withUrl.values()], fetched: fetched.map((e) => withUrl.get(e)) };
  return missingBytes(content, entries, fetchFn);
}

// load: replay-content.mjs replayContent or gameContent.
async function sourceInputs(manifest, sourceSpec, wanted, load) {
  const dir = await openCache(CACHE_NAME);
  const content = await openContent(dir);
  const bring = () => broughtInputs(manifest, sourceSpec, { dir, content }, load);
  if (sourceSpec.kind !== "http" || heldInMemory()) return bring();
  return withRoom(content, () => startBytes(sourceSpec, content, wanted), bring, { onNote: note });
}

const tellPlan = (plan, programBytes) =>
  postMessage({ plan: { ...plan, bytes: plan.bytes + programBytes } });

async function broughtInputs(manifest, sourceSpec, { dir, content: contentDir }, load) {
  const programBytes = programBytesOf(manifest, location.href);
  const files = await prepareFiles(dir, manifest.mounts);
  // the browser's cache keeps the program, and most likely has it when the store has the rest
  files.programBytes = files.download.plannedFiles > 0 ? await programBytes : 0;
  phase("content");
  const started = performance.now();
  const source = await openSource(sourceSpec, contentDir);
  const lazy = sourceSpec.kind === "http";
  const content = await load(source, {
    lazy,
    onPlan: (plan) => tellPlan(plan, files.programBytes),
  });
  const fallback = lazy ? fallbackEntries(content.packageEntries, sourceSpec.base) : null;
  const copies = withUrls(content.copies, sourceSpec.base);
  const gameFiles = () =>
    new Map([
      ...fileIndex(content.sdpFiles, new Map([...fallback, ...copies])),
      ...withUrls(previewEntries(content.sdpFiles), sourceSpec.base),
    ]);
  const whenIdle = (e) => ({ ...e, url: entryUrl(sourceSpec.base, e), priority: "low" });
  files.mounts[CONTENT_MOUNT] = content.blobs;
  files.content = {
    source: sourceSpec.kind,
    files: content.blobs.length,
    bytes: content.blobs.reduce((n, b) => n + b.data.size, 0),
    game: content.game,
    lazy,
    ...source.stats(),
    seconds: (performance.now() - started) / 1000,
  };
  return {
    expected: content.expected,
    files,
    demoFile: content.demoFile,
    sdpFiles: content.sdpFiles,
    cache: content.cache,
    archives: [packageArchive(content.game.package)],
    fallback,
    gameFiles: fallback && gameFiles(),
    // after the program, and the files that the engine waits for
    background: content.background.map(whenIdle),
    later: content.later.map(whenIdle),
  };
}

function census() {
  const counts = censusOf(self);
  return counts ? { ...counts } : undefined;
}

// A skirmish has no demo checksums to compare, so no `desync`.
function watchProgress(module, expected) {
  const { lastFrame } = expected;
  const sync = new LiveSync(expected.demo ?? []);
  let read = 0;
  let previous = { frame: 0, at: performance.now() };
  return setInterval(() => {
    const frame = engineFs.lastLoggedFrame(module) ?? 0;
    const added = sync.first === null ? engineFs.readFrom(module, engineFs.CHECKSUMS, read) : null;
    if (added) read = added.size;
    const desync = added ? sync.feed(added.text) : sync.first;
    const now = performance.now();
    const fps = ((frame - previous.frame) * 1000) / (now - previous.at);
    previous = { frame, at: now };
    postMessage({
      progress: {
        phase: "simulate",
        frame,
        lastFrame,
        fps,
        ...(desync === null ? {} : { desync }),
        memoryBytes: module.wasmMemory.buffer.byteLength,
        census: census(),
      },
    });
  }, PROGRESS_MS);
}

// (barui/config-watch.mjs) Starts once the engine's log has named a frame: BAR's LuaUI runs.
function watchBarConfig(module, gameRuns) {
  const tick = configWatcher({
    read: (path) => engineFs.readText(module, path),
    directory: engineFs.WRITE_DIR,
    running: gameRuns,
    post: (change) => postMessage({ barConfig: change }),
  });
  return setInterval(tick, CONFIG_MS);
}

// 0 in a build without it.
function renderInterface(module) {
  return Number(module._bar_render_interface?.() ?? 0);
}

// (engine/recoil/wasm/SleepSkip.cpp) 0 in a build without it.
function sleepControl(module) {
  return Number(module._bar_sleep_control?.() ?? 0);
}

// (archive-cache.mjs)
const packageArchive = (packageMd5) => `${CONTENT_MOUNT}/${packagePath(packageMd5)}`;

async function skirmishStart(mounts, demoFile) {
  const demo = demoBlob(mounts, demoFile);
  if (!demo) throw new Error(`the replay ${demoFile} is not among the files`);
  const setup = skirmishSetup(startScript(await gunzip(demo)));
  log(`[skirmish] ${setup.game} on ${setup.map}, against SimpleAI`);
  return skirmishScript(setup);
}

// What the run starts from: a skirmish setup's game, a replay's link, or the manifest alone.
function runInputs(manifest, request) {
  if (request.setup) return setupInputs(manifest, request);
  if (request.replay) return linkInputs(manifest, request);
  if (request.spectate && request.source) return spectateInputs(manifest, request);
  return manifestInputs(manifest);
}

// null for a replay.
async function liveScript(request, mounts, demoFile) {
  if (request.spectate) {
    log(`[spectate] through ${request.spectate}`);
    if (!request.handover?.script) throw new Error("the online page handed over no start script");
    return request.handover.script;
  }
  if (request.setup) {
    log(
      `[skirmish] ${request.setup.game} on ${request.setup.map.name}, against ${request.setup.ais?.map((slot) => slot.ai).join(", ") ?? "the scenario's AIs"}`,
    );
    return startScriptOf(request.setup);
  }
  return request.skirmish ? skirmishStart(mounts, demoFile) : null;
}

// A skirmish's end is not known: its playback bar spans an hour.
const SKIRMISH_FRAMES = 30 * 60 * 60;

function startEngine(createEngine, setup) {
  let module;
  let resolveExit;
  const exited = new Promise((resolve) => {
    resolveExit = resolve;
  });
  const config = {
    ...engineFs.wasmLocator(setup.wasm),
    instantiateWasm: setup.program.instantiateWasm,
    ...(setup.websocket ? websocketConfig(setup.websocket) : {}),
    arguments: setup.arguments,
    print: logEngine,
    printErr: logEngine,
    preRun: [(m) => setup.prepare(m)],
    onExit: (code) => resolveExit({ code }),
    onAbort: (reason) => resolveExit({ abort: String(reason) }),
  };
  const ready = createEngine(config).then((m) => {
    module = m;
    return m;
  });
  return { ready: Promise.race([ready, setup.program.failed]), exited, module: () => module };
}

const HELPER_STOP_MS = 5000;

// A worker whose program did not come says so without a message.
const helperFailure = (message) =>
  new LoadError(`the download's helper did not start: ${message || "its program did not load"}`, {
    step: "fallback",
    reason: "network",
  });

// The helper (fallback-worker.mjs) serves the background files, the engine's blocking lookups
// and the page's game-files reads (game-files.mjs). stop() resolves null if it does not answer in time.
async function startFallbackHelper(limits, { background, later }, gameFiles, source, known) {
  const shared = createShared();
  const { port1, port2 } = new MessageChannel();
  const news = new MessageChannel();
  postMessage({ news: news.port1 }, [news.port1]);
  const helper = new Worker(new URL("./fallback-worker.mjs", import.meta.url), {
    type: "module",
    name: "fallback",
  });
  let stopped;
  const summary = new Promise((resolve) => {
    stopped = resolve;
  });
  const stored = new Map(); // path -> the File the helper holds (fallback.mjs reads it in place)
  const ready = new Promise((resolve, reject) => {
    helper.onerror = ({ message }) => reject(helperFailure(message)); // nothing once it is ready
    helper.onmessage = ({ data }) => {
      if (data.stored) for (const { path, file } of data.stored) stored.set(path, file);
      else if (data.ready) resolve();
      else if (data.stopped) stopped(data.stopped);
      else if (data.note) note(data.note);
    };
  });
  const { kind, base, fallbacks } = source;
  const content = { kind, base, ...(fallbacks ? { fallbacks } : {}) };
  const memory = heldInMemory();
  const message = { shared, limits, background, later, source: content, known, memory };
  helper.postMessage(
    { ...message, gameFiles: { port: port1, index: gameFiles }, news: news.port2 },
    [port1, news.port2],
  );
  await ready;
  return {
    pagePort: port2,
    call: createCaller(shared, (entry) => helper.postMessage(entry)),
    stored: (entry) => stored.get(entry.path) ?? null,
    tidy: () => helper.postMessage({ tidy: true }),
    stop: () => helperSummary(helper, summary, HELPER_STOP_MS),
  };
}

// A player of a game on another server has BAR's logic widgets (whitelist).
const luaUIModeOf = (request) =>
  request.play && request.luaUI !== "barui" ? "whitelist" : request.luaUI;

const withUrls = (entries, base) =>
  new Map(Array.from(entries, ([key, e]) => [key, { ...e, url: entryUrl(base, e) }]));

function fallbackEntries(packageEntries, base) {
  return withUrls(
    packageEntries.map((e) => [e.md5, e]),
    base,
  );
}

// (stand-in.mjs)
const textureStandIn = (entry) =>
  isTexture(entry.name) ? standIn(entry.name, entry.unpackedSize) : null;

// (spectate/engine-watch.mjs)
function waitingNoted(call) {
  return (entry) => {
    postMessage({ waitingFor: entry.path });
    try {
      return call(entry);
    } finally {
      postMessage({ waitingFor: null });
    }
  };
}

function failFetch(error, entry) {
  postMessage({
    error: `${entry.path} was opened by the engine and could not be fetched: ${error.message}`,
    step: "fallback",
    file: entry.path,
    reason: error.reason,
  });
}

async function manifestOf(manifestUrl, arch, request) {
  const resolved = resolvedManifest(await fetchJson(manifestUrl), manifestUrl, {
    here: location.href,
    origins: request.origins ?? ownOrigin(location.href), // the page's allowed origins
  });
  return archManifest(resolved, arch);
}

const WARM_CONCURRENCY = 4; // the background's downloads at once while warming (the room goes on)

// Reported as the batch MODELS_BATCH so that a room's share of the download (warm-up.mjs
// warmShare) keeps rising while they come.
function modelsProgress(entries) {
  const plannedBytes = entries.reduce((sum, e) => sum + expectedBytes(e), 0);
  let receivedBytes = 0;
  return (entry) => {
    receivedBytes += expectedBytes(entry);
    const progress = { phase: "download", batch: MODELS_BATCH, plannedBytes, receivedBytes };
    postMessage({ progress });
  };
}

// Downloads what a run would, without starting the engine. Answers {warmed: {files, bytes, seconds}},
// or {warmed: null} where the browser would not keep them for the run.
async function warm(request) {
  await openCache(CACHE_NAME);
  if (heldInMemory()) return { warmed: null };
  const started = performance.now();
  const manifest = await manifestOf(request.manifest, request.arch ?? WASM64, request);
  const inputs = await runInputs(manifest, request);
  if (inputs.refusal) return { warmed: null, error: inputs.refusal };
  phase("warm-engine");
  await Promise.all(
    [manifest.engine, manifest.wasm].filter(Boolean).map((u) => downloadBytes(u, { line })),
  );
  phase("warm-background");
  const background = inputs.background ?? [];
  if (background.length > 0) {
    const dir = await openContent(await openCache(CACHE_NAME));
    const store = await openStore(dir, { fetchFn: storeFetch(request.source) });
    await store.prefetch(background, WARM_CONCURRENCY, modelsProgress(background));
  }
  const { files, bytes } = inputs.files.content ?? {};
  return {
    warmed: {
      files,
      bytes,
      models: background.length,
      seconds: (performance.now() - started) / 1000,
    },
  };
}

// The program's bytes are told once it is there: only the browser sees them come.
function program(manifest, plannedBytes = 0) {
  const tell = (receivedBytes, files) =>
    postMessage({
      progress: {
        phase: "download",
        batch: "program",
        plannedFiles: 1,
        plannedBytes,
        receivedBytes,
        downloadedFiles: files,
        finished: files > 0,
      },
    });
  if (plannedBytes > 0) tell(0, 0);
  return programLoader(programAddress(manifest, location.href), {
    line,
    onRetry: ({ attempt, error }) => note(`retry ${attempt} of the program: ${error.message}`),
    onReady: () => plannedBytes > 0 && tell(plannedBytes, 1),
  });
}

async function run(request) {
  const { manifest: manifestUrl, defaultSettings } = request;
  const timings = { started: performance.now() };
  const arch = request.arch ?? WASM64;
  const splat = await requireSplatFix(arch);
  const manifest = await manifestOf(manifestUrl, arch, request);
  log(`[engine] ${arch} build`);
  const widget = await fetchText(manifest.widget);
  const inputs = await runInputs(manifest, request);
  if (inputs.refusal) return { replayInfo: inputs.info, refused: true, error: inputs.refusal };
  const { files } = inputs;
  const live = request.skirmish || request.setup || request.spectate;
  const expected = live
    ? { replay: null, lastFrame: SKIRMISH_FRAMES, demo: [] }
    : expectedUntil(inputs.expected, request.frames);
  const script = await liveScript(request, files.mounts, inputs.demoFile);
  const settings = {
    ...engineFs.runSettings(defaultSettings, manifest.settings),
    ...(request.spectate ? networkClientSettings() : {}),
    ...workerSettings({
      requested: request.workers,
      manifestSettings: manifest.settings,
      cores: navigator.hardwareConcurrency,
    }),
  };
  const luaUI = luaUIReplacement(luaUIModeOf(request), settings, {
    ...request.uiOptions,
    autoReady: request.placeStart !== true,
    netPlayer: request.play === true,
  });
  const luaUIFiles = await Promise.all(
    (luaUI?.files ?? []).map(async ({ path, text, url }) => ({
      path,
      text: text ?? (await fetchText(url)),
    })),
  );
  if (luaUI && inputs.sdpFiles)
    files.mounts[CONTENT_MOUNT] = await withLuaUIStub(
      files.mounts[CONTENT_MOUNT],
      inputs.sdpFiles,
      luaUI.entry,
    );
  phase("load-engine");
  await downloadBytes(manifest.engine, { line }); // into the browser's cache: an import is not tried again
  const { default: createEngine } = await import(manifest.engine);
  mark("engine-js");
  let readCounts = () => null;
  let readTrace = () => null;
  const trace = manifest.readTrace ? createReadTrace() : null;
  let fallback = null;
  let logged = false;
  let engineStep = null;
  onLogLine = (line) => {
    if (!logged) mark("engine-first-log");
    logged = true;
    const step = enginePhaseOf(line);
    if (step && step !== engineStep) mark(step);
    engineStep = step ?? engineStep;
    trace?.setStep(step);
    if (step !== "start" || timings.firstFrame) return;
    timings.firstFrame = performance.now();
    fallback?.release();
    helper?.tidy(); // the store's leftovers, now that the load no longer waits on the store
  };
  const helper = inputs.fallback
    ? await startFallbackHelper(
        request.fallbackLimits,
        {
          background: backgroundPlan(
            backgroundMode(request.background, live),
            inputs.background ?? [],
          ),
          later: inputs.later ?? [],
        },
        inputs.gameFiles,
        request.source,
        [...inputs.fallback.values()].filter((e) => isFetched(e.name)),
      )
    : null;
  mark("helper");
  const blockCache = manifest.blockCache ? createBlockCache(manifest.blockCache) : null;
  const engine = startEngine(createEngine, {
    wasm: manifest.wasm,
    program: program(manifest, files.programBytes),
    arguments: engineFs.engineArguments(manifest.dataDir, {
      onlyLocal: !request.spectate && !request.hostRoom,
    }),
    websocket: request.spectate,
    prepare: (m) => {
      for (const [mount, blobs] of Object.entries(files.mounts))
        engineFs.mountReadOnly(m, mount, blobs);
      engineFs.writeRunFiles(m, {
        links: manifest.links,
        widget,
        speed: manifest.speed,
        stopFrame: request.frames,
        settings,
        demoFile: inputs.demoFile,
        script,
        archiveCache: inputs.cache,
        luaUIHandler: luaUI?.handler,
        luaUIFiles,
      });
      if (inputs.cache) engineFs.stampArchives(m, ARCHIVE_MTIME, inputs.archives);
      if (helper)
        fallback = installFallback(m, {
          entries: inputs.fallback,
          fetchFile: waitingNoted(helper.call),
          stored: helper.stored,
          onFailure: failFetch,
          origin: timings.started,
          standIn: textureStandIn,
        });
      if (blockCache) engineFs.cacheReads(m, blockCache, packPlace);
      readCounts = engineFs.countReads(m, (bytes) => {
        if (engineStep === "engine-archive")
          note(`the engine has read ${Math.round(bytes / 1e6)} MB`);
      });
      if (trace) readTrace = engineFs.traceReads(m, trace);
      mark("prepared");
    },
  });
  const module = await engine.ready;
  if (request.spectate) watchGameSocket(module);
  const hosting = request.hostRoom ? hostFriends(module, request.hostRoom) : null;
  const gameFiles = helper?.pagePort ?? null;
  postMessage(
    {
      engine: {
        memory: module.wasmMemory,
        renderInterface: renderInterface(module),
        sleepControl: sleepControl(module),
        gameFiles,
      },
    },
    gameFiles ? [gameFiles] : [],
  );
  timings.engineStarted = performance.now();
  phase("engine");
  const watcher = watchProgress(module, expected);
  const configTimer = live ? watchBarConfig(module, () => timings.firstFrame !== undefined) : null;
  const exit = await engine.exited;
  hosting?.close();
  clearInterval(watcher);
  clearInterval(configTimer);
  timings.ended = performance.now();
  phase("verify");
  const helperSummary = await helper?.stop();
  const reads = {
    ...readCounts(),
    blockCache: blockCache && { ...manifest.blockCache, ...blockCache.stats },
    readTrace: readTrace(),
  };
  const result = report({ module, manifest, expected, files, splat, exit, timings, reads });
  if (live) result.skirmish = true;
  if (fallback)
    result.files.fallback = { ...fallbackSummary(fallback.report()), helper: helperSummary };
  result.settings = settings;
  return inputs.info ? { replayInfo: inputs.info, ...result } : result;
}

// Emscripten's SOCKFS "close" event. A network client's engine does not time out
// (spectate/worker/network-client.mjs networkClientSettings), so the page says why frames stopped.
function watchGameSocket(module) {
  module.websocket.on("close", () => {
    log("[page] the game socket has closed");
    postMessage({ gameSocketClosed: true });
  });
}

// (room-host.mjs) Friends reach the game server on HOST_PORT through the room's socket.
function hostFriends(module, roomUrl) {
  log(`[room] hosting through ${new URL(roomUrl).pathname}`);
  const socket = new WebSocket(roomUrl);
  socket.addEventListener("close", () => log("[room] the room's socket closed"));
  return hostRoom(socket, () => boundSocket(module.FS.streams, HOST_PORT));
}

function unchecked(checksums) {
  const framesLogged = checksums.split("\n").filter((line) => line.trim() !== "").length;
  return { checked: false, framesLogged, problems: [] };
}

function report({ module, manifest, expected, files, splat, exit, timings, reads }) {
  const checksums = engineFs.readText(module, engineFs.CHECKSUMS);
  const timing = engineFs.readText(module, engineFs.TIMING);
  const sync = expected.replay === null ? unchecked(checksums) : verify(checksums, expected);
  const engineSeconds = (timings.ended - timings.engineStarted) / 1000;
  const result = {
    replay: expected.replay,
    exit,
    sync,
    simTime: simSummary(timing, expected.lastFrame),
    wallSeconds: {
      total: (timings.ended - timings.started) / 1000,
      engine: engineSeconds,
      firstFrame: timings.firstFrame && (timings.firstFrame - timings.started) / 1000,
    },
    wallMsPerFrame: sync.framesLogged
      ? Math.round((engineSeconds * 1e6) / sync.framesLogged) / 1000
      : null,
    linearMemoryBytes: module.wasmMemory.buffer.byteLength,
    files: {
      download: files.download,
      content: files.content,
      openSeconds: files.openSeconds,
      engineReads: reads,
    },
    hardwareConcurrency: navigator.hardwareConcurrency,
    arch: manifest.arch,
    splat,
    userAgent: navigator.userAgent,
  };
  if (manifest.dump)
    Object.assign(result, {
      checksums,
      timing,
      stats: engineFs.readText(module, engineFs.STATS),
      profile: engineFs.readText(module, engineFs.PROFILE),
    });
  const problems = [...sync.problems];
  if (exit.code !== 0)
    problems.unshift(
      exit.abort ? `engine aborted: ${exit.abort}` : `engine exit code ${exit.code}`,
    );
  if (problems.length > 0) result.error = problems.join("; ");
  return result;
}

self.onmessage = async ({ data }) => {
  if (data.memoryCensus) installCensus(self);
  try {
    const result = await (data.warm ? warm(data) : run(data));
    flushLog(repeats.drain());
    postMessage({ done: result });
  } catch (error) {
    flushLog(repeats.drain());
    postMessage({
      error: errorText(error),
      step: currentPhase,
      file: error.file,
      reason: error.reason,
    });
  }
};
