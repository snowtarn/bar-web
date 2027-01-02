// The simulation worker: brings the game files into OPFS, starts the wasm engine (its main()
// runs on a pthread of this worker) and reports progress and the verified result (docs/engine-port.md).
// With only a manifest, every file and the expected checksums come from it. With a replay link as
// well, the replay, its game and map come from a content source (sources.mjs).
// Messages from the page, {manifest, ...}:
//   arch           wasm64 (default) or wasm32
//   phone          true: a 64-bit engine gets a smaller memory maximum (engine-memory.mjs)
//   replay, source the replay link and its content source: {kind: "http", base},
//                  {kind: "folder", handle}, {kind: "files", files} or {kind: "opfs", path}
//   api            the replay API's address (tests)
//   luaUI          the LuaUI mode (luaui-mode.mjs)
//   workers        the engine's thread count
//   skirmish       true: a live game against SimpleAI on the replay's game and map
//   setup          a skirmish setup: that game, no replay at all
//   spectate       the relay's game socket; with play: true as a player; handover: {script, battle}
//   defaultSettings  engine settings the manifest's own override key by key
//   interfaceSettings  the settings that BAR's LuaUI keeps, under the default ones: a running
//                  game may change them, so a snapshot fits whatever they are
//   record         a recording run (recording-run.mjs): the file name for the raw recording in the
//                  page's private file system; the result says what it `recorded`
//   replayFile     the replay file, where the page has it already
//   memoryCensus   true: count the workers this worker makes (memory/census.mjs)
//   snapshots      whether the game may go on from the data host's snapshot of it (player/snapshot/):
//                  false: never, true: wait for it, "ahead": unless it takes too long (ahead.mjs)
//   takeSnapshot   {settleMs}: load, answer {snapshot: Blob} once the game has run so long, go on
//   warm           true: only download what such a run would, answer {done: {warmed}}
//   ahead          true: fetch what a run needs until its map shows, and wait. The next such message
//                  is another choice, the first without it the run, which takes over what has come and
//                  what is under way (content-ahead.mjs). Nothing is told before the run (outbox.mjs).
//   endAhead       true: no run needs what is on its way so far
// Messages to the page: {phase}, {log: [lines]}, {progress}, {line: "lost" | "back"} (line.mjs),
// {silentHost: its name, or null once it answers} (host-watch.mjs),
// {done: result}, {error, step, file, reason, host} (load-error.mjs), {news: port}, on which the
// helper tells its downloads, {mapStored: true} once the map's whole archive is there, and {engine: {memory, renderInterface, gameFiles}} once the engine
// runs.

import { CACHE_NAME } from "../../shared/content-store/cache-layout.mjs";
import { holdItems } from "../../shared/content-store/content-items.mjs";
import { heldInMemory } from "../../shared/content-store/storage-root.mjs";
import { ownOrigin } from "../../shared/own-address.mjs";
import { WASM64 } from "../../ui/engine-support.mjs";
import { configWatcher } from "../barui/config-watch.mjs";
import { startScript } from "../data/demo.mjs";
import { gunzip } from "../data/gzip.mjs";
import { parseSdp } from "../data/rapid.mjs";
import { censusOf, installCensus } from "../memory/census.mjs";
import { HOST_PORT, startScriptOf } from "../skirmish/setup.mjs";
import { lostTo, NOTHING_FOUND, snapshotAhead } from "../snapshot/ahead.mjs";
import { bakedSetup, commanderToTell, nameToTell } from "../snapshot/baked-setup.mjs";
import {
  argumentsOf,
  describeSetup,
  findSnapshotOf,
  mayHaveSnapshot,
  settingsOf,
} from "../snapshot/game-start.mjs";
import { partsOf, sizeByPieces } from "../snapshot/pieces.mjs";
import { gameGoesOn, resumeFrom, snapshotConfig } from "../snapshot/resume.mjs";
import { gameLoaded, planSnapshot, takeSnapshot } from "../snapshot/take.mjs";
import { spectatedGame, websocketConfig } from "../spectate/worker/network-client.mjs";
import { boundSocket, hostRoom } from "../spectate/worker/room-host.mjs";
import { ARCHIVE_MTIME } from "./archive-cache.mjs";
import { backgroundMode, backgroundPlan } from "./background-plan.mjs";
import { createBlockCache } from "./block-cache.mjs";
import { createContentAhead } from "./content-ahead.mjs";
import { syncEngineFiles } from "./engine-files.mjs";
import * as engineFs from "./engine-fs.mjs";
import { EngineLogFilter } from "./engine-log-filter.mjs";
import { engineMemory } from "./engine-memory.mjs";
import { enginePhaseOf } from "./engine-phase.mjs";
import { errorText } from "./error-text.mjs";
import { fallbackSummary, installFallback } from "./fallback.mjs";
import { fileIndex } from "./game-files.mjs";
import { previewEntries } from "./game-previews.mjs";
import { openHelper } from "./helper.mjs";
import { createHostWatch } from "./host-watch.mjs";
import { lazyFile } from "./lazy-file.mjs";
import { createLine } from "./line.mjs";
import { luaUIReplacement } from "./luaui-mode.mjs";
import { withLuaUIStub } from "./luaui-stub.mjs";
import { downloadBytes, downloadText } from "./memory-store.mjs";
import { archManifest, byMount, cacheEntries, resolvedManifest } from "./mounts.mjs";
import { expectedBytes, openCache, openContent, openStore } from "./opfs-cache.mjs";
import { createOutbox } from "./outbox.mjs";
import { packPlace } from "./pack-store.mjs";
import { isFetched, isTexture } from "./prefetch.mjs";
import {
  compileAhead,
  programAddress,
  programBytesOf,
  programLoader,
  programRequest,
} from "./program.mjs";
import { progressReports } from "./progress.mjs";
import { createReadTrace } from "./read-trace.mjs";
import { openRecording, RECORDING_SETTINGS } from "./recording-run.mjs";
import { remembered } from "./remembered.mjs";
import { RepeatSampler } from "./repeat-sampler.mjs";
import {
  CONTENT_MOUNT,
  gameCache,
  gameContent,
  mapEntry,
  replayContent,
  resumedContent,
  startEntries,
} from "./replay-content.mjs";
import { engineMismatch, requestInfo } from "./replay-link.mjs";
import { demoBlob, skirmishScript, skirmishSetup } from "./skirmish.mjs";
import { readSnapshotApart } from "./snapshot-reader.mjs";
import {
  directoryAt,
  entryUrl,
  fetchPart,
  fileListSource,
  folderSource,
  httpSource,
} from "./sources.mjs";
import { standIn } from "./stand-in.mjs";
import { missingBytes, withRoom } from "./storage-room.mjs";
import { storeFetch } from "./store-fetch.mjs";
import { expectedUntil, gameEndIn, LiveSync, simSummary, verify } from "./sync-check.mjs";
import { MODELS_BATCH } from "./warm-up.mjs";
import { checkWideMemory, staysBelow } from "./wide-memory.mjs";
import { poolThreads } from "./workers.mjs";

const PACKAGE_FILE = /^packages\/([0-9a-f]{32})\.sdp$/;
const LOG_FLUSH_MS = 250;
const PROGRESS_MS = 1000;
const CONFIG_MS = 1000;
const LAZY_BYTES = 1e6; // an engine file above this is not brought for a resumed game
const BLOCKS_IN_PLAY = 8; // the read cache once the game runs: 1 MB in place of up to 64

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
const outbox = createOutbox((message, transfer) => postMessage(message, transfer), {
  now: wallNow,
});
const phase = (name, post = outbox.post) => {
  currentPhase = name;
  post({ phase: name, at: wallNow() });
};
// A moment inside a phase, not a step of the loading screen.
const mark = (name) => postMessage({ mark: name, at: wallNow() });
const note = (line) => outbox.post({ note: line });

const line = createLine({ onState: (state) => outbox.post({ line: state }) });

// A site's data comes from a host of its own, that of a content source's `base`.
const watchHost = remembered(
  (host) => {
    if (host === location.host) return (fetchFn) => fetchFn;
    return createHostWatch((silent) => outbox.post({ silentHost: silent ? host : null }));
  },
  { settled: () => Promise.resolve() },
);
const watched = ({ base }) => watchHost(new URL(base, location.href).host);

// A fetch of the engine's own files and program, which most sites have on the data's host.
const engineFetch = (url, options) => watched({ base: url })(fetch)(url, options);

const fetchText = (url) => downloadText(url, { line });
const fetchJson = async (url) => JSON.parse(await fetchText(url));

// `onPlanned(stats)` hears what is missing before the first of it comes.
async function prepareFiles(
  dir,
  manifest,
  { wanted = () => true, onPhase = phase, onPlanned = () => {} } = {},
) {
  const entries = cacheEntries(manifest.mounts).filter(wanted);
  const report = progressReports(outbox.post, { total: entries.length });
  const { download, openFiles, inPack } = await syncEngineFiles(dir, manifest, entries, {
    line,
    fetchFn: engineFetch,
    onProgress: (stats) => {
      report(stats);
      onPlanned(stats);
    },
    onNote: note,
    onPhase,
  });
  onPhase("mount");
  const started = performance.now();
  const files = byMount(entries, await openFiles());
  return { download, mounts: files, inPack, openSeconds: (performance.now() - started) / 1000 };
}

// The engine's own files for a game that goes on from a snapshot: it has read the large ones and
// the textures, so without the pack each of these is fetched only when it is read again, by the
// blocking `helper.call`, which is set once there is a helper.
async function prepareResumed(dir, manifest) {
  const helper = { call: null };
  const isLazy = (file) => file.size > LAZY_BYTES || isTexture(file.path);
  const files = await prepareFiles(dir, manifest, { wanted: (entry) => !isLazy(entry) });
  const entries = cacheEntries(manifest.mounts).filter(isLazy);
  const whenRead = (entry) => lazyFile(entry.size, [], () => new Blob([helper.call(entry)]));
  const lazy = byMount(entries, entries.map(files.inPack ?? whenRead));
  const all = Object.keys(manifest.mounts).map((mount) => [
    mount,
    [...(files.mounts[mount] ?? []), ...(lazy[mount] ?? [])],
  ]);
  return { ...files, mounts: Object.fromEntries(all), helper };
}

// With a game package in the /content mount, the engine gets its archive cache.
async function manifestInputs(manifest) {
  if (!manifest.expected) throw new Error("no replay: the engine's manifest names none of its own");
  const dir = await openCache(CACHE_NAME);
  const [expected, files] = await Promise.all([
    fetchJson(manifest.expected),
    prepareFiles(dir, manifest),
  ]);
  const inputs = { expected, files, demoFile: manifest.demoFile };
  const content = files.mounts[CONTENT_MOUNT] ?? [];
  const sdp = content.find((f) => PACKAGE_FILE.test(f.name));
  if (!sdp) return inputs;
  const md5 = PACKAGE_FILE.exec(sdp.name)[1];
  const byName = new Map(content.map((f) => [f.name, f.data]));
  const sdpFiles = parseSdp(await gunzip(sdp.data));
  const cache = await gameCache(md5, sdpFiles, (path) => byName.get(path));
  return { ...inputs, sdpFiles, cache };
}

// The parts of a map stay for a start whose other files change.
const partOnce = remembered(fetchPart, { keyOf: (url, from) => `${from} ${url}` });

// `signal`: ends the downloads.
async function openSource(spec, cacheDir, signal) {
  const post = outbox.of(signal);
  if (spec.kind === "http")
    return httpSource(spec.base, cacheDir, {
      fetchFn: watched(spec)(storeFetch(spec)),
      partFn: partOnce,
      signal,
      line,
      onProgress: progressReports(post),
      onNote: note,
      onPhase: (name) => phase(name, post),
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
  const { replayFile } = request;
  const wanted = { game: info.gameVersion, map: info.map, replay: replayFile ? null : info };
  const inputs = await sourceInputs(manifest, request.source, wanted, (source, options) =>
    replayContent(source, info, { ...options, replayFile }),
  );
  return { info, ...inputs };
}

// `ahead`: the signal of a start that is not asked for yet.
function setupInputs(manifest, request, { setup = request.setup, ahead, packsBeside } = {}) {
  const load = (source, options) => gameContent(source, setup, { ...options, packsBeside });
  return sourceInputs(manifest, request.source, setup, load, ahead);
}

// A game that goes on from a snapshot waits for none of its content: the snapshot carries what is
// read first (snapshot/pieces.mjs), and the rest comes while the game runs. The engine waits for a
// file that it opens before.
async function resumedInputs(manifest, request, signal) {
  const { base } = request.source;
  const cacheDir = await openCache(CACHE_NAME);
  const contentDir = await openContent(cacheDir);
  const files = await prepareResumed(cacheDir, manifest);
  phase("content", outbox.of(signal));
  const source = await openSource(request.source, contentDir, signal);
  const content = await resumedContent(source, request.setup);
  files.mounts[CONTENT_MOUNT] = content.blobs;
  files.content = { source: "http", game: content.game, lazy: true, ...source.stats() };
  return { ...lazyInputs(content, base), files };
}

const mountedPath = ({ path }) => `${CONTENT_MOUNT}/${path}`;

// A map that is not stored yet, with the parts of it that the snapshot carries.
function withMapParts({ lazyMap, ...inputs }, pieces) {
  if (!lazyMap) return { ...inputs, lazyMap };
  const path = mountedPath(lazyMap.entry);
  const entry = { ...lazyMap.entry, size: sizeByPieces(pieces, path) };
  return { ...inputs, lazyMap: { entry, parts: partsOf(pieces, path) } };
}

// A pool file that the snapshot carries, or null.
function carriedFile(pieces, entry) {
  const piece = pieces.find(({ path }) => path === mountedPath(entry));
  return piece ? new Blob([piece.bytes]) : null;
}

// Game version and map come from the online page's handover.
function spectateInputs(manifest, request) {
  phase("resolve");
  const game = spectatedGame(request.handover?.battle);
  log(`[spectate] ${game.game} on ${game.map.name}`);
  return setupInputs(manifest, request, { setup: game });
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

// load: replay-content.mjs replayContent or gameContent. No other game's files make room for a start
// that is not asked for yet.
async function sourceInputs(manifest, sourceSpec, wanted, load, ahead) {
  const content = await openContent(await openCache(CACHE_NAME));
  const bring = () => broughtInputs(manifest, sourceSpec, { content, signal: ahead }, load);
  if (ahead || sourceSpec.kind !== "http" || heldInMemory()) return bring();
  return withRoom(content, () => startBytes(sourceSpec, content, wanted), bring, { onNote: note });
}

// The program's bytes are told once it is there: only the browser sees them come.
function tellProgram(plannedBytes, came) {
  if (plannedBytes === 0) return;
  outbox.post({
    progress: {
      phase: "download",
      batch: "program",
      plannedFiles: 1,
      plannedBytes,
      receivedBytes: came ? plannedBytes : 0,
      downloadedFiles: came ? 1 : 0,
      finished: came,
    },
  });
}

// The engine's own files come beside the game's, whose steps the page shows. `programBytes`: what the
// program takes. The browser's cache keeps it, and most likely has it when the store has the rest.
function startEngineFiles(manifest) {
  const asked = programBytesOf(manifest, location.href, engineFetch);
  let planned;
  const missing = new Promise((resolve) => {
    planned = ({ plannedFiles }) => resolve(plannedFiles);
  });
  const files = openCache(CACHE_NAME).then((dir) =>
    prepareFiles(dir, manifest, { onPhase: () => {}, onPlanned: planned }),
  );
  files.catch(() => planned({ plannedFiles: 0 })); // told where it is waited for
  const programBytes = missing.then((n) => (n > 0 ? asked : 0));
  return { files, programBytes, told: programBytes.then((bytes) => tellProgram(bytes, false)) };
}

const engineFilesBeside = remembered(startEngineFiles, { settled: ({ files }) => files });

// The plan's bytes come on top of what is told before it: the engine's files and its program.
async function broughtInputs(manifest, sourceSpec, { content: contentDir, signal }, load) {
  const engine = engineFilesBeside(manifest);
  const post = outbox.of(signal);
  const onPlan = async (plan) => {
    await engine.told;
    post({ plan });
  };
  phase("content", post);
  const started = performance.now();
  const source = await openSource(sourceSpec, contentDir, signal);
  const lazy = sourceSpec.kind === "http";
  const [engineFiles, content] = await Promise.all([engine.files, load(source, { lazy, onPlan })]);
  const files = {
    ...engineFiles,
    mounts: { ...engineFiles.mounts },
    programBytes: await engine.programBytes,
  };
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
    cache: content.cache,
    helper:
      content.first?.length > 0 ? firstBeside(manifest, sourceSpec, content.first, post) : null,
    ...(lazy ? lazyInputs(content, sourceSpec.base) : { sdpFiles: content.sdpFiles }),
  };
}

// The game's code comes while the engine starts, after the program, which it needs first.
function firstBeside(manifest, source, first, post) {
  const helper = openHelper({ source }, { post });
  const withUrl = (e) => ({ ...e, url: entryUrl(source.base, e) });
  helper.bring(first.map(withUrl), compiledProgram(manifest));
  return helper;
}

// The files that come while the engine runs, and those it may ask for.
function lazyInputs(content, base) {
  const fallback = fallbackEntries(content.packageEntries, base);
  const copies = withUrls(content.copies, base);
  const { lazyMap } = content;
  const withUrl = (e) => ({ ...e, url: entryUrl(base, e) });
  const whenIdle = (e) => ({ priority: "low", ...withUrl(e) });
  return {
    sdpFiles: content.sdpFiles,
    lazyMap: lazyMap && { ...lazyMap, entry: withUrl(lazyMap.entry) },
    fallback,
    gameFiles: new Map([
      ...fileIndex(content.sdpFiles, new Map([...fallback, ...copies])),
      ...withUrls(previewEntries(content.sdpFiles), base),
    ]),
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

async function skirmishStart(mounts, demoFile) {
  const demo = demoBlob(mounts, demoFile);
  if (!demo) throw new Error(`the replay ${demoFile} is not among the files`);
  const setup = skirmishSetup(startScript(await gunzip(demo)));
  log(`[skirmish] ${setup.game} on ${setup.map}, against SimpleAI`);
  return skirmishScript(setup);
}

// Whether the engine may start before the game's code is there. Not where the helper would hold the
// files in a memory of its own, nor where a snapshot tells from the reads what it has to carry.
const mayRunAhead = ({ takeSnapshot: taking }) => !taking && !heldInMemory();

// What the run starts from: a skirmish setup's game, a replay's link, or the manifest alone.
function runInputs(manifest, request) {
  if (request.setup) return setupInputs(manifest, request, { packsBeside: mayRunAhead(request) });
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
    ...setup.memory,
    ...(setup.websocket ? websocketConfig(setup.websocket) : {}),
    arguments: setup.arguments,
    print: logEngine,
    printErr: logEngine,
    preRun: [(m) => setup.prepare(m)],
    ...(setup.initialized ? { onRuntimeInitialized: () => setup.initialized(config) } : {}),
    onExit: (code) => resolveExit({ code }),
    onAbort: (reason) => resolveExit({ abort: String(reason) }),
  };
  const ready = createEngine(config).then((m) => {
    module = m;
    return m;
  });
  return { ready: Promise.race([ready, setup.program.failed]), exited, module: () => module };
}

// A player of a game on another server has BAR's logic widgets (whitelist).
const luaUIModeOf = (request) =>
  request.play && request.luaUI !== "barui" ? "whitelist" : request.luaUI;

const helperOf = ({ source, fallbackLimits: limits }) =>
  openHelper({ source, limits, memory: heldInMemory() });

// Of the files the engine may open, those that it has not got.
function notMounted(entries, blobs) {
  const mounted = new Set(blobs.map(({ name }) => name));
  return [...entries.values()].filter((e) => isFetched(e.name) && !mounted.has(e.path));
}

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
    postMessage({ waitingFor: { path: entry.path, name: entry.name } });
    try {
      return call(entry);
    } finally {
      postMessage({ waitingFor: null });
    }
  };
}

// The page may read all of the map without holding up the engine.
const mapStored = () => postMessage({ mapStored: true });

// The map's archive, mounted before all of it is there (replay-content.mjs mapParts).
function lazyMapBlob({ entry, parts }, helper) {
  const fetched = () => {
    try {
      return new Blob([waitingNoted(helper.call)(entry)]);
    } catch (error) {
      failFetch(error, entry);
      throw error;
    }
  };
  const whole = () => helper.stored(entry) ?? fetched();
  return { name: entry.path, data: lazyFile(entry.size, parts, whole) };
}

function failFetch(error, entry) {
  postMessage({
    error: `${entry.path} was opened by the engine and could not be fetched: ${error.message}`,
    step: "fallback",
    file: entry.path,
    reason: error.reason,
    host: error.host,
  });
}

// A lazily fetched file's failure is a failed read to the engine.
const EIO = 29;
const failingAsRead =
  ({ FS }, call) =>
  (entry) => {
    try {
      return call(entry);
    } catch (error) {
      failFetch(error, entry);
      throw new FS.ErrnoError(EIO);
    }
  };

const archOf = (request) => request.arch ?? WASM64;

const wideMemory = remembered((arch) => checkWideMemory(arch)); // once: the check takes 4 GiB

// Whether the engine's memory may grow to 4 GB only (engine-memory.mjs).
const hasSmallMemory = async (request) =>
  request.phone || staysBelow(await wideMemory(archOf(request)));

const manifestOf = remembered(
  async (request) => {
    const resolved = resolvedManifest(await fetchJson(request.manifest), request.manifest, {
      here: location.href,
      origins: request.origins ?? ownOrigin(location.href), // the page's allowed origins
    });
    return archManifest(resolved, archOf(request));
  },
  { keyOf: (request) => `${archOf(request)} ${request.manifest}` },
);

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
  const manifest = await manifestOf(request);
  const inputs = await runInputs(manifest, request);
  if (inputs.refusal) return { warmed: null, error: inputs.refusal };
  phase("warm-engine");
  await Promise.all(
    [manifest.engine, manifest.wasm].filter(Boolean).map((u) => downloadBytes(u, { line })),
  );
  tellProgram(inputs.files.programBytes ?? 0, true);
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

const program = (manifest, compiled, plannedBytes = 0) =>
  programLoader(programAddress(manifest, location.href), {
    fetchFn: engineFetch,
    line,
    request: programRequest(manifest),
    compiled,
    onRetry: ({ attempt, error }) => note(`retry ${attempt} of the program: ${error.message}`),
    onReady: () => tellProgram(plannedBytes, true),
  });

// The engine's script and program, which need nothing of the game's files, come beside them. The script
// comes into the browser's cache: an import is not tried again.
const engineScript = remembered((manifest) => downloadBytes(manifest.engine, { line }));
const compiledProgram = remembered((manifest) =>
  compileAhead(programAddress(manifest, location.href), {
    fetchFn: engineFetch,
    line,
    request: programRequest(manifest),
  }),
);

function engineAhead(manifest) {
  const script = retried(() => engineScript(manifest));
  script.catch(() => {}); // told where it is waited for
  return { script, compiled: compiledProgram(manifest) };
}

async function tellCompiled(manifest) {
  const { programBytes, told } = engineFilesBeside(manifest);
  await told;
  if (await compiledProgram(manifest)) tellProgram(await programBytes, true);
}

// Answers the program's bytes while it still comes, else 0.
function programUnderWay(manifest) {
  let bytes = 0;
  let compiled = false;
  engineFilesBeside(manifest).programBytes.then(
    (planned) => {
      bytes = planned;
    },
    () => {}, // told where the engine's files are waited for
  );
  compiledProgram(manifest).then(() => {
    compiled = true;
  });
  return () => (compiled ? 0 : bytes);
}

// Another map needs none of its downloads, another choice of the same map takes them over once stored.
function endWithChoice(helper, signals) {
  if (signals.map.aborted) helper.close();
  signals.map.addEventListener("abort", helper.close);
  signals.choice.addEventListener("abort", () => helper.whole.then(helper.close, helper.close));
}

async function inputsAhead(manifest, request, signals) {
  const packsBeside = mayRunAhead(request);
  const inputs = await setupInputs(manifest, request, { ahead: signals.map, packsBeside });
  if (inputs.helper) endWithChoice(inputs.helper, signals);
  return inputs;
}

// The snapshot's download as one of the load's batches: {onRead, end}. One that is given up is no more
// than what came of it. As the program, it is most likely in the browser's cache where the store has the
// engine's files, and then it is not told.
function snapshotReport(manifest, onRead) {
  const report = progressReports(outbox.post, { batch: "snapshot", plannedFiles: 1 });
  let isNew = false;
  let receivedBytes = 0;
  engineFilesBeside(manifest).programBytes.then(
    (bytes) => {
      isNew = bytes > 0;
    },
    () => {}, // told where the engine's files are waited for
  );
  const tell = (stats) => isNew && report({ receivedBytes, ...stats });
  return {
    onRead(came, all) {
      receivedBytes = came;
      tell({ plannedBytes: all, downloadedFiles: 0 });
      onRead(came, all);
    },
    end: () =>
      receivedBytes > 0 &&
      tell({ plannedBytes: receivedBytes, downloadedFiles: 1, finished: true }),
  };
}

// What a start of the setup card's choice needs until its map shows: the snapshot of its game, and only
// where there is none, or none in time, what a load takes. Nothing more than the manifest on a site without an engine, whose policy lets nothing be compiled, or in a browser that cannot run it.
async function startAhead(request, signals) {
  const manifest = await manifestOf(request);
  await wideMemory(archOf(request));
  engineAhead(manifest);
  tellCompiled(manifest);
  const load = remembered(() => inputsAhead(manifest, request, signals));
  const bring = async ({ onRead, ...options }) => {
    if (!mayTakeSnapshot(request)) return NOTHING_FOUND;
    const report = snapshotReport(manifest, onRead);
    return snapshotStart(manifest, request, { ...options, ...report }).finally(report.end);
  };
  const others = { came: line.bytes, program: programUnderWay(manifest) };
  const snapshot = snapshotAhead(bring, signals.choice, { others, tell: tellRest });
  const loadUnlessFound = async ({ snapshot: found }) => {
    if (!found && !signals.choice.aborted) await (await load()).helper?.whole;
  };
  const whole = snapshot.settled.then(loadUnlessFound);
  whole.catch(() => {}); // told where the inputs are waited for
  return { load, snapshot, whole };
}

const tellRest = (ms) =>
  note(`the snapshot's rest takes ${(ms / 1000).toFixed(1)} s by the downloads' pace`);

let contentAhead = null; // (content-ahead.mjs)

const aheadOf = (request) =>
  createContentAhead((setup, signals) => startAhead({ ...request, setup }, signals));

function bringAhead(request) {
  outbox.hold();
  contentAhead ??= aheadOf(request);
  contentAhead.bring(request.setup);
}

// A run asks once more for what failed ahead of it.
const retried = (ask) => (contentAhead ? ask().catch(ask) : ask());

async function startFromAhead(request) {
  const { load, snapshot } = await contentAhead.take(request.setup);
  return orLoad(await snapshot.taken(), () => loadInputs(load()));
}

async function loadInputs(ahead) {
  const inputs = await ahead;
  if (inputs.helper?.failed()) throw new Error("the helper did not start");
  return inputs;
}

async function freshStart(manifest, request) {
  const found = request.snapshots === true ? await snapshotStart(manifest, request) : NOTHING_FOUND;
  return orLoad(found, () => runInputs(manifest, request));
}

// Whether all of a snapshot is there as the start is pressed: the game is then there in a moment.
const snapshotThere = ({ setup }) =>
  Boolean(setup && contentAhead?.brought(setup)?.snapshot.whole());

const mayTakeSnapshot = (request) => mayHaveSnapshot(request) && mayRunAhead(request);

// What was brought ahead, or a snapshot from now on, else what the run brings itself.
function startOf(manifest, request) {
  const fresh = () => freshStart(manifest, request);
  if (request.snapshots === "ahead" && mayTakeSnapshot(request)) contentAhead ??= aheadOf(request);
  return contentAhead ? startFromAhead(request).catch(fresh) : fresh();
}

// What stands in for the game's LuaUI: its entry file, and the texts it finds in the write directory.
// A recording has the game's own LuaUI loaded: it names the players' colours.
async function luaUIOf(request, settings, fromSnapshot) {
  if (request.record) return { texts: {} };
  const luaUI = luaUIReplacement(luaUIModeOf(request), settings, {
    ...request.uiOptions,
    autoReady: request.placeStart !== true,
    netPlayer: request.play === true,
    fromSnapshot,
    startUnit: fromSnapshot && commanderToTell(request.setup),
    ownName: fromSnapshot && nameToTell(request.setup),
  });
  const files = await Promise.all(
    (luaUI?.files ?? []).map(async ({ path, text, url }) => ({
      path,
      text: text ?? (await fetchText(url)),
    })),
  );
  return { entry: luaUI?.entry, texts: { luaUIHandler: luaUI?.handler, luaUIFiles: files } };
}

// (snapshot/ahead.mjs) A start from the data host's snapshot of this game, its files opened.
async function snapshotStart(manifest, request, { signal, onRead } = {}) {
  const fetchFn = watched(request.source)(fetch);
  const { snapshot: wanted, others } = await findSnapshotOf(manifest, request, fetchFn);
  if (!wanted) return others ? lostTo("none-fits") : NOTHING_FOUND;
  const onFailure = (error) => note(`no start from the snapshot: ${errorText(error)}`);
  const options = { small: await hasSmallMemory(request), line, signal, onRead };
  const [snapshot, inputs] = await Promise.all([
    readSnapshotApart(wanted, onFailure, options),
    resumedInputs(manifest, request, signal),
  ]);
  if (!snapshot) return { snapshot, refused: true };
  return { inputs: withMapParts(inputs, snapshot.state.pieces), snapshot, refused: false };
}

// `found` as snapshotStart answers it, or the load with the files that `load` brings.
const orLoad = async (found, load) => (found.snapshot ? found : { ...found, inputs: await load() });

// A snapshot is made of the setup that its description names.
const askedRun = (request) =>
  request.takeSnapshot ? { ...request, setup: bakedSetup(request.setup) } : request;

async function run(asked) {
  const request = askedRun(asked);
  const timings = { started: performance.now() };
  const arch = archOf(request);
  outbox.release();
  postMessage({ snapshotThere: snapshotThere(request) });
  const splat = await wideMemory(arch);
  const manifest = await retried(() => manifestOf(request));
  log(`[engine] ${arch} build`);
  const ahead = engineAhead(manifest);
  const live = request.skirmish || request.setup || request.spectate;
  const settings = request.record
    ? { ...settingsOf(manifest, request), ...RECORDING_SETTINGS }
    : settingsOf(manifest, request);
  const [widget, { inputs, snapshot, refused, lost }] = await Promise.all([
    fetchText(manifest.widget),
    startOf(manifest, request),
  ]);
  if (snapshot) mark("snapshot-read");
  if (refused) mark("snapshot-refused");
  if (lost) mark(`snapshot-${lost}`);
  if (inputs.refusal) return { replayInfo: inputs.info, refused: true, error: inputs.refusal };
  const { files } = inputs;
  const expected = live
    ? { replay: null, lastFrame: SKIRMISH_FRAMES, demo: [] }
    : expectedUntil(inputs.expected, request.frames);
  const luaUI = await luaUIOf(request, settings, Boolean(snapshot));
  const script = await liveScript(request, files.mounts, inputs.demoFile);
  if (luaUI.entry && inputs.sdpFiles)
    files.mounts[CONTENT_MOUNT] = await withLuaUIStub(
      files.mounts[CONTENT_MOUNT],
      inputs.sdpFiles,
      luaUI.entry,
    );
  phase("load-engine");
  await ahead.script;
  const { default: createEngine } = await import(manifest.engine);
  mark("engine-js");
  let readCounts = () => null;
  let readTrace = () => null;
  const trace = manifest.readTrace ? createReadTrace() : null;
  let fallback = null;
  let logged = false;
  let engineStep = null;
  let gameEnd = Number.POSITIVE_INFINITY;
  onLogLine = (line) => {
    gameEnd = Math.min(gameEnd, gameEndIn(line));
    if (!logged) mark("engine-first-log");
    logged = true;
    const step = enginePhaseOf(line);
    if (step && step !== engineStep) mark(step);
    engineStep = step ?? engineStep;
    trace?.setStep(step);
    if (step !== "start" || timings.firstFrame) return;
    timings.firstFrame = performance.now();
    blockCache?.shrink(BLOCKS_IN_PLAY);
    fallback?.release();
    engine.module()?.endIdleThreads?.(); // the load leaves many; an engine without it keeps them
    helper?.tidy(); // the store's leftovers, now that the load no longer waits on the store
  };
  const helper = inputs.fallback
    ? await (inputs.helper ?? helperOf(request)).serve({
        background: backgroundPlan(
          backgroundMode(request.background, live),
          inputs.background ?? [],
        ),
        later: inputs.later ?? [],
        resumed: snapshot !== null,
        gameFiles: inputs.gameFiles,
        onArrived: (path) => path === inputs.lazyMap?.entry.path && mapStored(),
        known: notMounted(inputs.fallback, files.mounts[CONTENT_MOUNT]),
      })
    : null;
  mark("helper");
  if (inputs.lazyMap) files.mounts[CONTENT_MOUNT].push(lazyMapBlob(inputs.lazyMap, helper));
  if (!inputs.lazyMap || helper.stored(inputs.lazyMap.entry)) mapStored();
  const runFiles = engineFs.runFiles({
    ...luaUI.texts,
    widget,
    speed: manifest.speed,
    stopFrame: request.frames,
    demoFile: inputs.demoFile,
    script,
  });
  const written = { files: runFiles, settings };
  const carried = (entry) => snapshot && carriedFile(snapshot.state.pieces, entry);
  const blockCache = manifest.blockCache ? createBlockCache(manifest.blockCache) : null;
  const small = await hasSmallMemory(request);
  const recording = request.record ? await openRecording(request.record) : null;
  const engine = startEngine(createEngine, {
    wasm: manifest.wasm,
    program: program(manifest, ahead.compiled, files.programBytes),
    memory: snapshot ? snapshotConfig(snapshot) : engineMemory({ arch, small }),
    arguments: argumentsOf(manifest, request),
    websocket: request.spectate,
    initialized: request.takeSnapshot ? planSnapshot : undefined,
    prepare: (m) => {
      const call = helper && failingAsRead(m, waitingNoted(helper.call));
      for (const [mount, blobs] of Object.entries(files.mounts))
        engineFs.mountReadOnly(m, mount, blobs);
      if (files.helper) files.helper.call = call;
      if (snapshot) {
        resumeFrom(snapshot, m, poolThreads(settings));
        engineFs.writeTexts(m, written);
      } else
        engineFs.writeRunFiles(m, {
          ...written,
          links: manifest.links,
          archiveCache: inputs.cache,
        });
      engineFs.stampArchives(m, ARCHIVE_MTIME, engineFs.archivesIn(files.mounts));
      if (helper)
        fallback = installFallback(m, {
          entries: inputs.fallback,
          fetchFile: waitingNoted(helper.call),
          stored: (entry) => carried(entry) ?? helper.stored(entry),
          onFailure: failFetch,
          origin: timings.started,
          standIn: textureStandIn,
        });
      recording?.mount(m);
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
  if (snapshot) await gameGoesOn(module);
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
  if (snapshot) helper.begin();
  timings.engineStarted = performance.now();
  phase("engine");
  if (request.takeSnapshot)
    await postSnapshot(
      module,
      { description: await describeSetup(manifest, request), threads: poolThreads(settings) },
      { folder: `${CONTENT_MOUNT}/`, blockSize: manifest.blockCache?.blockSize ?? 1 },
      request.takeSnapshot,
    );
  const watcher = watchProgress(module, expected);
  const configTimer = live ? watchBarConfig(module, () => timings.firstFrame !== undefined) : null;
  const exit = await engine.exited;
  const recorded = recording?.close();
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
  const checksums = engineFs.readText(module, engineFs.CHECKSUMS);
  const sync = live ? unchecked(checksums) : verify(checksums, expected, gameEnd);
  const run = { module, manifest, expected, files, splat, exit, timings, reads, checksums, sync };
  const result = report(run);
  if (recorded) result.recorded = { ...recorded, checksums };
  if (live) result.skirmish = true;
  if (fallback)
    result.files.fallback = { ...fallbackSummary(fallback.report()), helper: helperSummary };
  result.settings = settings;
  return inputs.info ? { replayInfo: inputs.info, ...result } : result;
}

// The page reads what its renderer reads first, and answers through the port.
function pageReadsFirst() {
  const { port1, port2 } = new MessageChannel();
  postMessage({ readFirst: port2 }, [port2]);
  return new Promise((resolve) => {
    port1.onmessage = resolve;
  });
}

async function postSnapshot(module, made, content, { settleMs }) {
  await gameLoaded(module, renderInterface(module), settleMs);
  const parts = await takeSnapshot(module, made, content, pageReadsFirst);
  postMessage({ snapshot: new Blob(parts) });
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

function report(run) {
  const { module, manifest, expected, files, splat, exit, timings, reads, checksums, sync } = run;
  const timing = engineFs.readText(module, engineFs.TIMING);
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
  if (data.endAhead) return contentAhead?.end();
  if (data.ahead) return bringAhead(data);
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
      host: error.host,
    });
  }
};
