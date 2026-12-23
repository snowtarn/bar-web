// What a person sees while a replay loads (the replay page and the viewer share it):
// the step the load is in and how long it has taken, what has been done in it, the
// current speed, and a warning when nothing arrives; on a failure, the step, the
// file and the browser's error text. It is fed the messages of the simulation worker
// (sim-worker.mjs) and redraws itself every second, so a hang shows as a hang. The
// same lines go to the console with their time, and with `?log=1` so does every line
// the engine prints.

import { PROBLEMS } from "../../ui/problems.mjs";
import { noteStep, track } from "../../usage/track.mjs";
import { neededSize } from "../viewer/download-notice.mjs";
import { DEFAULT_LIMITS } from "./download.mjs";
import { enginePhaseOf } from "./engine-phase.mjs";
import { createQuietWatch, QUIET_TEXT } from "./load-quiet.mjs";
import { STAGES, stagesOf } from "./load-stages.mjs";
import { shortageIn } from "./storage-full.mjs";

const MIB = 1024 * 1024;
const GAME_FPS = 30;
const TICK_MS = 1000;
const CONSOLE_STATUS_MS = 5000;
const SPEED_WINDOW_MS = 5000;
const ETA_MIN_MS = 5000; // an average over less time says little
const ETA_MIN_SHARE = 0.02;
const SILENCE_WARN_MS = 3000;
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

const mib = (bytes) => `${(bytes / MIB).toFixed(bytes < 10 * MIB ? 1 : 0)} MiB`;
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
    samples: [],
    lastGrowth: start,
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

function addDownload(model, progress, now) {
  model.download = progress;
  model.batches.set(progress.batch ?? 0, progress);
  const received = totals(model).receivedBytes;
  const last = model.samples[model.samples.length - 1];
  model.startedAt ??= now;
  if (!last || received > last.bytes) model.lastGrowth = now;
  model.samples.push({ at: now, bytes: received });
  model.samples = model.samples.filter((s) => now - s.at <= 2 * SPEED_WINDOW_MS);
}

const SUMMED = ["plannedFiles", "plannedBytes", "receivedBytes", "reusedFiles", "reusedBytes"];

function totals(model) {
  const sum = Object.fromEntries(SUMMED.map((key) => [key, 0]));
  for (const p of model.batches.values()) for (const key of SUMMED) sum[key] += p[key] ?? 0;
  sum.doneFiles = [...model.batches.values()].reduce((n, p) => n + (p.downloadedFiles ?? 0), 0);
  sum.plannedBytes = Math.max(sum.plannedBytes, sum.receivedBytes); // an estimate may fall short
  sum.estimated = [...model.batches.values()].some((p) => p.plannedEstimated);
  return sum;
}

const about = (t) => (t.estimated ? "about " : "");

function toDownloadLine(t) {
  const stored = t.reusedBytes > 0 ? ` (${mib(t.reusedBytes)} already stored)` : "";
  if (t.plannedFiles === 0) return `nothing to download${stored}`;
  return `${about(t)}${mib(t.plannedBytes)} to download in ${count(t.plannedFiles)} files${stored}`;
}

// Bytes received against bytes to download (a file's size is estimated before it comes).
function receivedLine(t) {
  const share =
    t.plannedBytes > 0
      ? ` (${Math.min(100, Math.round((t.receivedBytes / t.plannedBytes) * 100))}%)`
      : "";
  return `received ${mib(t.receivedBytes)} of ${about(t)}${mib(t.plannedBytes)}${share}, ${count(t.doneFiles)} of ${count(t.plannedFiles)} files stored`;
}

function speedLine(model, t, now) {
  const current = speedOf(model.samples, now);
  if (t.receivedBytes === 0) return null;
  const elapsed = now - model.startedAt;
  const average = elapsed > 0 ? t.receivedBytes / (elapsed / 1000) : 0;
  const parts = [`${mib(current)}/s now`, `${mib(average)}/s on average`];
  const left = t.plannedBytes - t.receivedBytes;
  const meaningful =
    elapsed >= ETA_MIN_MS &&
    average > 0 &&
    t.receivedBytes >= ETA_MIN_SHARE * t.plannedBytes &&
    left > 0;
  if (meaningful) parts.push(`about ${duration(Math.ceil(left / average / 10) * 10_000)} left`);
  return `speed: ${parts.join(", ")}`;
}

function downloadLines(model, now) {
  const plan =
    model.plan && ["content", "download"].includes(model.step) ? [planText(model.plan)] : [];
  const p = model.download;
  if (!p || model.step !== "download") return plan;
  const t = totals(model);
  const lines = [...plan, toDownloadLine(t)];
  if (t.plannedFiles > 0)
    lines.push(receivedLine(t), speedLine(model, t, now) ?? "waiting for the first bytes");
  if (p.retries > 0) lines.push(`retries so far: ${p.retries}`);
  const silent = now - model.lastGrowth;
  if (t.plannedFiles > t.doneFiles && silent > SILENCE_WARN_MS)
    lines.push(
      `no data for ${duration(silent)}: a request may be stuck (it is given up after ${DEFAULT_LIMITS.stallMs / 1000} s)`,
    );
  return lines;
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
  const { step, file, text } = model.error;
  const where = model.steps[step] ?? step ?? "starting";
  return [`ERROR while ${where}${file ? `, file ${file}` : ""}`, text];
}

// For the person: what they can do about it, where that is known. The log keeps the error.
function toldLines(model) {
  const bytes = shortageIn(model.error.text);
  if (bytes === null) return errorLines(model);
  const { title, text } = PROBLEMS.storageShort(neededSize(bytes));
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
    stages: stagesOf(model),
    step,
    elapsed: duration(now - model.stepStart),
    total: duration(now - model.start),
    detail: model.error || model.finished ? [] : detailLines(model, now),
    error: model.error ? toldLines(model) : null,
    finished: model.finished,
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
  const there = t.receivedBytes + t.reusedBytes + t.doneFiles;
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
  if (data.plan) {
    model.plan = data.plan;
    lines.push(planText(data.plan));
  }
  if (data.progress) receiveProgress(model, data.progress, now);
  if (data.error) {
    model.error = { step: data.step ?? model.step, file: data.file, text: data.error };
    lines.push(...errorLines(model));
  }
  if (data.done) model.finished = `done: ${data.done.error ?? "sync ok"}`;
  return lines;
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
    if (!watch?.quiet(now) || model.error || model.finished) return null;
    tellQuiet(now);
    return QUIET_TEXT;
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
