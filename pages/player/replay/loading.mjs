// What a person sees while a replay loads (the replay page and the viewer share it):
// the step the load is in and how long it has taken, what has been done in it, the
// current speed, and a warning when nothing arrives; on a failure, the step, the
// file and the browser's error text. It is fed the messages of the simulation worker
// (sim-worker.mjs) and redraws itself every second, so a hang shows as a hang. The
// same lines go to the console with their time, and with `?log=1` so does every line
// the engine prints.

import { noteStep, track } from "../../usage/track.mjs";
import { enginePhaseOf } from "./engine-phase.mjs";
import { createQuietWatch, LOST_TEXT, QUIET_TEXT } from "./load-quiet.mjs";
import { STAGES, stagesOf } from "./load-stages.mjs";
import { megabytes } from "./megabytes.mjs";
import { toldFailure } from "./told-failure.mjs";
import { MODELS_BATCH } from "./warm-up.mjs";

const MIB = 1024 * 1024;
const GAME_FPS = 30;
const TICK_MS = 1000;
const CONSOLE_STATUS_MS = 5000;
const SPEED_WINDOW_MS = 5000;
const ETA_MIN_MS = 5000; // an average over less time says little
const ETA_MIN_SHARE = 0.02;
const HISTORY_LINES = 2000;
const LINE_MAX = 100;
const LOAD_MESSAGE = /\[LoadScreen::SetLoadMessage\] text="([^"]*)"/;
const LAST_TIME_MIN_MS = 10_000;

export const STEPS = {
  resolve: "looking up the replay",
  "verify-files": "verifying stored files",
  download: "downloading",
  content: "reading the replay and its game package",
  mount: "mounting the files for the engine",
  "load-engine": "loading the engine program",
  engine: "the engine is starting",
  "engine-archive": "engine: checking the game archive",
  "engine-map": "engine: loading the map",
  "engine-game": "engine: loading the game",
  start: "starting the game",
  simulate: "playing",
  verify: "checking the checksums",
};

export function duration(ms) {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

const count = (n) => n.toLocaleString("en");

function planText(plan) {
  if (plan.lazy)
    return `${count(plan.files)} game files and the map ahead, the game's other files as the engine opens them`;
  return `the whole game: ${count(plan.files)} files, and the map`;
}

// Bytes per second since the newest sample at least SPEED_WINDOW_MS old (or the first):
// falls off while no new bytes arrive.
export function speedOf(samples, now) {
  const last = samples[samples.length - 1];
  const anchor = samples.findLast((s) => now - s.at >= SPEED_WINDOW_MS) ?? samples[0];
  if (!last || now <= anchor.at) return 0;
  return Math.max(0, (last.bytes - anchor.bytes) / ((now - anchor.at) / 1000));
}

export function createModel(start, { steps = STEPS, stages = STAGES } = {}) {
  const model = {
    steps,
    stages,
    start,
    step: null,
    stepStart: start,
    spent: {}, // step -> ms in finished stretches
    download: null,
    batches: new Map(), // batch -> its latest progress
    startedAt: null,
    plan: null,
    expected: 0, // bytes of the whole load, once its plan is known
    lost: false, // the connection, as the workers' last word has it (line.mjs)
    samples: [],
    progress: null,
    notes: [],
    error: null,
    finished: null,
  };
  return model;
}

function enterStep(model, step, now) {
  if (step === model.step) return;
  noteStep(step);
  if (model.step) model.spent[model.step] = (model.spent[model.step] ?? 0) + now - model.stepStart;
  model.step = step;
  model.stepStart = now;
}

function spentBy(model, now) {
  if (!model.step) return {};
  const before = model.spent[model.step] ?? 0;
  return { ...model.spent, [model.step]: before + now - model.stepStart };
}

function addDownload(model, progress, now) {
  model.download = progress;
  model.batches.set(progress.batch ?? 0, progress);
  model.startedAt ??= now;
  model.samples.push({ at: now, bytes: totals(model).receivedBytes });
  model.samples = model.samples.filter((s) => now - s.at <= 2 * SPEED_WINDOW_MS);
}

const SUMMED = [
  "plannedFiles",
  "plannedBytes",
  "receivedBytes",
  "reusedFiles",
  "reusedBytes",
  "asideBytes", // of files that no batch planned (opfs-cache.mjs openStore)
];

function totals(model) {
  const sum = Object.fromEntries(SUMMED.map((key) => [key, 0]));
  for (const p of model.batches.values()) for (const key of SUMMED) sum[key] += p[key] ?? 0;
  sum.doneFiles = [...model.batches.values()].reduce((n, p) => n + (p.downloadedFiles ?? 0), 0);
  // an estimate may fall short
  sum.plannedBytes = Math.max(sum.plannedBytes, sum.receivedBytes, model.expected);
  return sum;
}

// Until the plan names the whole load its size is not known: the first files are a small part.
function receivedLine(model, t) {
  const received = `received ${megabytes(t.receivedBytes)}`;
  if (!model.plan) return `${received} MB`;
  const share = Math.min(100, Math.floor((t.receivedBytes / t.plannedBytes) * 100));
  return `${received} of about ${megabytes(t.plannedBytes)} MB, ${share}%`;
}

// Rounded up, to ten seconds or to minutes.
function roughly(ms) {
  const tens = Math.ceil(ms / 10_000) * 10;
  return tens < 60 ? `${tens} s` : `${Math.ceil(ms / 60_000)} min`;
}

function timeLeft(model, t, now) {
  const elapsed = now - model.startedAt;
  const left = t.plannedBytes - t.receivedBytes;
  const told = t.receivedBytes >= ETA_MIN_SHARE * t.plannedBytes && elapsed >= ETA_MIN_MS;
  if (!model.plan || !told || left <= 0) return null;
  const ms = (left * elapsed) / t.receivedBytes;
  return `about ${roughly(ms)} left`;
}

const KB = 1000;

// While nothing comes there is no telling when the rest will.
function speedLine(model, t, now) {
  const speed = Math.round(speedOf(model.samples, now) / KB);
  const left = speed > 0 ? timeLeft(model, t, now) : null;
  const told = speed < 100 ? `${speed} KB/s` : `${megabytes(speed * KB)} MB/s`;
  return [told, left].filter(Boolean).join(", ");
}

const isComing = (p) => !p.finished && p.plannedFiles > p.downloadedFiles;

// The models still come while the engine loads.
function downloadLines(model, now) {
  const shown = model.step === "download" || model.step === "load-engine" || inEngine(model);
  if (!shown || ![...model.batches.values()].some(isComing)) return [];
  const t = totals(model);
  return [receivedLine(model, t), speedLine(model, t, now)];
}

function stepLine(model, now) {
  const label = model.steps[model.step] ?? model.step ?? "starting";
  return `${label}: ${duration(now - model.stepStart)} (loading for ${duration(now - model.start)})`;
}

function finishedSteps(model) {
  const parts = Object.entries(model.spent)
    .filter(([, ms]) => ms >= 100)
    .map(([step, ms]) => `${model.steps[step] ?? step} ${duration(ms)}`);
  return parts.length > 0 ? [`done: ${parts.join(", ")}`] : [];
}

function errorLines(model) {
  const { step, file, error } = model.error;
  const where = model.steps[step] ?? step ?? "starting";
  return [`ERROR while ${where}${file ? `, file ${file}` : ""}`, error];
}

function toldLines(model) {
  const { title, text } = toldFailure(model.error);
  return [title, text];
}

function playingLine(p) {
  return [
    `frame ${p.frame} of ${p.lastFrame}`,
    `${p.fps.toFixed(0)} frames/s (x${(p.fps / GAME_FPS).toFixed(1)})`,
    `wasm memory ${(p.memoryBytes / MIB).toFixed(0)} MiB`,
  ].join(", ");
}

export function render(model, now) {
  if (model.error) return errorLines(model).join("\n");
  if (model.finished) return model.finished;
  if (model.step === "simulate" && model.progress) return playingLine(model.progress);
  return [stepLine(model, now), ...downloadLines(model, now), ...finishedSteps(model)].join("\n");
}

export function snapshot(model, now) {
  const step = model.steps[model.step] ?? model.step ?? "starting";
  return {
    stages: stagesOf({ ...model, share: sharesOf(model) }),
    step,
    elapsed: duration(now - model.stepStart),
    total: duration(now - model.start),
    detail: model.error || model.finished ? [] : detailLines(model, now),
    error: model.error ? toldLines(model) : null,
    finished: model.finished,
  };
}

// How much has come of what the engine waits for, and of what comes while it loads.
function sharesOf(model) {
  const { receivedBytes, plannedBytes } = totals(model);
  const models = model.batches.get(MODELS_BATCH) ?? {};
  const later = models.plannedBytes ?? model.plan?.backgroundBytes ?? 0;
  const laterCame = models.receivedBytes ?? 0;
  const share = (came, all) => (all > 0 ? Math.min(1, came / all) : 0);
  return {
    download: model.plan ? share(receivedBytes - laterCame, plannedBytes - later) : 0,
    "engine-game": share(laterCame, later),
  };
}

// A long stretch without a number still moves: the engine's last load message shows.
function detailLines(model, now) {
  const engine = inEngine(model) && model.lastLine ? [model.lastLine] : [];
  const last = model.lastMs >= LAST_TIME_MIN_MS ? [lastTimeLine(model.lastMs)] : [];
  return [...downloadLines(model, now), ...engine, ...last];
}

export const lastTimeLine = (ms) => `Last time this took about ${Math.round(ms / 1000)} s.`;

const inEngine = (model) => model.step === "engine" || inEngineStep(model);

// The engine's own load message ("Loading Map Tiles"), at most LINE_MAX characters;
// "" for its internals and warnings.
export function engineLineText(line) {
  const text = (LOAD_MESSAGE.exec(String(line))?.[1] ?? "").trim();
  if (text.startsWith("[")) return "";
  return text.length > LINE_MAX ? `${text.slice(0, LINE_MAX - 1)}…` : text;
}

const inEngineStep = (model) => /^(engine-|start)/.test(model.step ?? "");

function stepLines(model, step, now) {
  if (step === model.step) return [];
  enterStep(model, step, now);
  return [`step: ${model.steps[step] ?? step}`];
}

// What grows while a load moves: the step, the bytes and files there, the frame.
function reached(model) {
  const t = totals(model);
  const there = t.receivedBytes + t.asideBytes + t.reusedBytes + t.doneFiles;
  return `${model.step} ${there} ${model.progress?.frame ?? 0}`;
}

// Whether the message `data` shows the load moving, `before` being reached() ahead of it. A
// note does not: a request retried over and over gets nowhere.
function movedBy(model, data, before) {
  return (
    Boolean(data.log?.length || data.plan || data.mark || data.engine) || reached(model) !== before
  );
}

export function receive(model, data, now) {
  const lines = [];
  if (data.phase && !(data.phase === "engine" && inEngineStep(model)))
    lines.push(...stepLines(model, data.phase, now));
  for (const line of data.log ?? []) {
    const text = engineLineText(line);
    if (text) model.lastLine = text;
    const step = enginePhaseOf(line);
    if (step && model.step !== "simulate") lines.push(...stepLines(model, step, now));
  }
  if (data.note) lines.push(data.note);
  if (data.line) {
    model.lost = data.line === "lost";
    lines.push(model.lost ? "no bytes: the connection may be lost" : "bytes come again");
  }
  if (data.plan) lines.push(receivePlan(model, data.plan));
  if (data.progress) receiveProgress(model, data.progress, now);
  if (data.error) {
    const { error, step = model.step, file, reason } = data;
    model.error = { step, file, error, reason };
    lines.push(...errorLines(model));
  }
  if (data.done) model.finished = `done: ${data.done.error ?? "sync ok"}`;
  return lines;
}

// Its bytes come on top of what the batches before it planned.
function receivePlan(model, plan) {
  model.plan = plan;
  model.expected = totals(model).plannedBytes + (plan.bytes ?? 0);
  return `${planText(plan)}, about ${megabytes(model.expected)} MB to download in all`;
}

function receiveProgress(model, progress, now) {
  if (progress.phase === "download") return addDownload(model, progress, now);
  model.progress = progress;
  if (progress.frame > 0) enterStep(model, "simulate", now);
}

// Once per load.
function quietTeller(model) {
  let told = false;
  return (now) => {
    if (told) return;
    told = true;
    const seconds = Math.round((now - model.start) / 1000);
    track("load_stalled", { step: model.step ?? "starting", seconds });
  };
}

export function createLoading({
  show = () => {},
  log = console.info,
  verbose = new URLSearchParams(globalThis.location?.search).get("log") === "1",
  clock = () => performance.now(),
  steps,
  stages,
  memory = null, // load-memory.mjs
  quietMs = null, // load-quiet.mjs; for a load whose every step sends news
} = {}) {
  const model = createModel(clock(), { steps, stages });
  model.lastMs = memory?.last() ?? null;
  const stamp = () =>
    `[load ${new Date().toISOString().slice(11, 23)} +${duration(clock() - model.start)}]`;
  const lines = [];
  let count = 0;
  const remember = (line) => {
    lines.push(line);
    count += 1;
    if (lines.length > HISTORY_LINES) lines.shift();
  };
  const print = (line) => {
    const stamped = `${stamp()} ${line}`;
    remember(stamped);
    log(stamped);
  };
  let lastStatusLog = clock();
  const watch = quietMs === null ? null : createQuietWatch(clock(), quietMs);
  const tellQuiet = quietTeller(model);
  const quietAt = (now) => {
    if (model.error || model.finished) return null;
    const quiet = watch?.quiet(now);
    if (quiet) tellQuiet(now);
    if (model.lost) return LOST_TEXT;
    return quiet ? QUIET_TEXT : null;
  };
  const showNow = (now) =>
    show(render(model, now), { ...snapshot(model, now), quiet: quietAt(now) });
  const tick = () => {
    const now = clock();
    showNow(now);
    if (now - lastStatusLog < CONSOLE_STATUS_MS) return;
    lastStatusLog = now;
    print(render(model, now).replaceAll("\n", " | "));
  };
  const timer = setInterval(tick, TICK_MS);
  const stop = () => clearInterval(timer);
  return {
    text: () => render(model, clock()),
    snapshot: () => snapshot(model, clock()),
    history: () => ({ lines, count }),
    // Each step's time so far, in milliseconds.
    spent: () => spentBy(model, clock()),
    // The bytes the load downloaded and the ones it found stored already.
    bytes: () => {
      const t = totals(model);
      return { received: t.receivedBytes, reused: t.reusedBytes };
    },
    receive(data) {
      for (const line of data.log ?? []) {
        remember(`[engine] ${line}`);
        if (verbose) log(`[engine] ${line}`);
      }
      const before = reached(model);
      for (const line of receive(model, data, clock())) print(line);
      if (movedBy(model, data, before)) watch?.moved(clock());
      if (data.done || data.error) stop();
      showNow(clock());
    },
    stop,
    // News from outside the load: a friend this game waits for got further.
    moved: () => watch?.moved(clock()),
    // Pages call this on every status tick once the load is over: the first call is the load's time.
    loaded() {
      if (!model.error && !model.loaded) memory?.keep(clock() - model.start);
      model.loaded = true;
      stop();
    },
  };
}
