import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLoading,
  createModel,
  duration,
  engineLineText,
  lastTimeLine,
  receive,
  render,
  snapshot,
  speedOf,
} from "./loading.mjs";

const SECOND = 1000;
const MIB = 1024 * 1024;
const MB = 1e6;
// A batch of 100 files: 40 MB (5 files) stored already, 95 files and 100 MB to download.
const batch = (over = {}) => ({
  phase: "download",
  batch: 1,
  files: 100,
  plannedFiles: 95,
  plannedBytes: 100 * MB,
  downloadedFiles: 10,
  reusedFiles: 5,
  reusedBytes: 40 * MB,
  downloadedBytes: 20 * MB,
  receivedBytes: 20 * MB,
  retries: 0,
  ...over,
});

// A model that has been in the download step for 20 s.
function downloading() {
  const model = createModel(0);
  receive(model, { phase: "resolve" }, 0);
  receive(model, { phase: "download" }, 1 * SECOND);
  return model;
}

test("durations read as seconds, then minutes", () => {
  assert.equal(duration(4200), "4.2 s");
  assert.equal(duration(125_000), "2 min 5 s");
});

test("speed is the bytes of the last five seconds", () => {
  const samples = [
    { at: 0, bytes: 0 },
    { at: 5 * SECOND, bytes: 50 * MIB },
    { at: 10 * SECOND, bytes: 100 * MIB },
  ];
  assert.equal(speedOf(samples, 10 * SECOND), 10 * MIB);
  assert.equal(Math.round((speedOf(samples, 12 * SECOND) / MIB) * 10), 71); // nothing new for 2 s: it decays
  assert.equal(speedOf(samples, 40 * SECOND), 0);
});

// The plan of a load whose files come to `bytes`, `backgroundBytes` of them while the engine loads.
const planOf = (bytes, backgroundBytes = 0) => ({
  plan: { lazy: true, files: 1200, poolFiles: 17000, bytes, backgroundBytes },
});
const detailAt = (model, now) => snapshot(model, now).detail.join("\n");

test("before the plan is known no size is told, since the first files are a small part", () => {
  const model = downloading();
  receive(model, { progress: batch({ receivedBytes: 1.4 * MB }) }, 2 * SECOND);
  assert.match(detailAt(model, 3 * SECOND), /^received 1\.4 MB$/m);
});

test("the size is the whole load's from the plan on, whatever batch is under way", () => {
  const model = downloading();
  const first = batch({ plannedBytes: 1 * MB, receivedBytes: 1 * MB });
  receive(model, { progress: first }, 2 * SECOND);
  receive(model, planOf(145 * MB), 2 * SECOND);
  const content = batch({ batch: 2, plannedBytes: 47 * MB, receivedBytes: 28 * MB });
  receive(model, { progress: content }, 12 * SECOND);
  assert.match(detailAt(model, 12 * SECOND), /received 29 of about 146 MB, 19%/);
});

test("the models that come while the engine loads are told, and move the load", () => {
  const model = downloading();
  receive(model, planOf(100 * MB, 90 * MB), 2 * SECOND);
  receive(model, { phase: "engine" }, 20 * SECOND);
  const models = (receivedBytes) =>
    batch({ batch: "models", plannedBytes: 90 * MB, receivedBytes });
  receive(model, { progress: models(30 * MB) }, 21 * SECOND);
  assert.match(detailAt(model, 22 * SECOND), /received 30 of about 100 MB, 30%/);
  receive(model, { progress: { ...models(90 * MB), finished: true } }, 23 * SECOND);
  assert.equal(detailAt(model, 24 * SECOND), "");
});

test("speed is shown, with the time left once enough has come", () => {
  const model = downloading();
  receive(model, planOf(100 * MB), 2 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 0, plannedBytes: 0 }) }, 10 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 10 * MB }) }, 12 * SECOND);
  assert.doesNotMatch(render(model, 12 * SECOND), /left/); // two seconds say little
  receive(model, { progress: batch({ receivedBytes: 40 * MB }) }, 20 * SECOND);
  assert.match(render(model, 20 * SECOND), /^3\.8 MB\/s, about 20 s left$/m);
  assert.match(render(model, 60 * SECOND), /^0 KB\/s$/m); // nothing comes: no telling
});

test("a slow line's speed is told in KB/s, with the time left", () => {
  const model = downloading();
  receive(model, planOf(100 * MB), 2 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 0, plannedBytes: 0 }) }, 2 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 20 * MB }) }, 400 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 20.2 * MB }) }, 404 * SECOND);
  assert.match(render(model, 404 * SECOND), /^50 KB\/s, about 27 min left$/m);
});

test("the engine's own log lines move the steps along, and playing shows the frame", () => {
  const model = downloading();
  const line = (text) => `[f=-000001] [LoadScreen::SetLoadMessage] text="${text}"`;
  receive(model, { log: ["[PreGame::AddMapArchivesToVFS][server=1] using map"] }, 20 * SECOND);
  receive(model, { phase: "engine" }, 20 * SECOND); // arrives after the log, must not undo it
  assert.match(render(model, 21 * SECOND), /^engine: checking the game archive/);
  receive(model, { log: [line("Loading SMF")] }, 40 * SECOND);
  assert.match(render(model, 41 * SECOND), /^engine: loading the map/);
  receive(model, { log: [line("Loading Unit Definitions")] }, 42 * SECOND);
  assert.match(render(model, 43 * SECOND), /^engine: loading the game/);
  receive(
    model,
    { progress: { phase: "simulate", frame: 30, lastFrame: 900, fps: 60, memoryBytes: MIB } },
    50 * SECOND,
  );
  assert.equal(
    render(model, 51 * SECOND),
    "frame 30 of 900, 60 frames/s (x2.0), wasm memory 1 MiB",
  );
});

test("a step is logged once, not again for each engine line in it", () => {
  const model = downloading();
  const framed = (frame) =>
    `[f=${String(frame).padStart(7, "0")}] [RenderInterface] commands: 1 applied`;
  assert.deepEqual(receive(model, { log: [framed(1)] }, 50 * SECOND), ["step: starting the game"]);
  assert.deepEqual(receive(model, { log: [framed(2), framed(3)] }, 51 * SECOND), []);
  assert.deepEqual(receive(model, { phase: "start" }, 52 * SECOND), []);
});

test("an error shows the step, the file and the browser's text", () => {
  const model = downloading();
  receive(
    model,
    { error: "LoadError: pool/96/5f.gz: no bytes", step: "download", file: "pool/96/5f.gz" },
    30 * SECOND,
  );
  assert.equal(
    render(model, 31 * SECOND),
    "ERROR while downloading, file pool/96/5f.gz\nLoadError: pool/96/5f.gz: no bytes",
  );
});

test("the console gets the steps, notes and, every five seconds, the status", async () => {
  const now = 0;
  const lines = [];
  const loading = createLoading({ log: (l) => lines.push(l), clock: () => now, verbose: false });
  loading.receive({ phase: "resolve" });
  loading.receive({ note: "3 files already stored, 7 to download" });
  loading.receive({ log: ["engine says hi"] });
  loading.stop();
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\[load \d\d:\d\d:\d\d\.\d{3} \+0\.0 s\] step: looking up the replay$/);
  assert.match(lines[1], /\] 3 files already stored, 7 to download$/);
});

test("with log=1 every engine line goes to the console", () => {
  const lines = [];
  const loading = createLoading({ log: (l) => lines.push(l), verbose: true });
  loading.receive({ log: ["engine says hi"] });
  loading.stop();
  assert.deepEqual(lines, ["[engine] engine says hi"]);
});

test("the log has the plan: the files ahead, and the size of all", () => {
  const model = downloading();
  const [lazy] = receive(model, planOf(145 * MB), 1 * SECOND);
  assert.match(lazy, /^1,200 game files and the map ahead, .*, about 145 MB to download in all$/);
  const whole = { lazy: false, files: 3, poolFiles: 3, bytes: 0 };
  assert.match(receive(model, { plan: whole }, 1 * SECOND)[0], /^the whole game: 3 files, and the/);
});

test("the screen's snapshot has the stages, the step and the download's lines", () => {
  const model = downloading();
  receive(model, planOf(100 * MB), 2 * SECOND);
  receive(model, { progress: batch() }, 10 * SECOND);
  const snap = snapshot(model, 12 * SECOND);
  assert.equal(snap.step, "downloading");
  assert.equal(snap.elapsed, "11.0 s");
  assert.deepEqual(snap.stages.map((s) => s.state).slice(0, 2), ["active", "waiting"]);
  assert.match(snap.detail.join("\n"), /received 20 of about 100 MB, 20%/);
  assert.equal(snap.error, null);
});

test("a failed load says what happened in plain words, and the log has the error", () => {
  const model = downloading();
  const error = "LoadError: map.sd7: HTTP 404 (waiting for the response; 1 attempt)";
  const logged = receive(model, { error, file: "map.sd7", reason: "missing" }, 5 * SECOND);
  const snap = snapshot(model, 6 * SECOND);
  assert.deepEqual(snap.error, [
    "A part of the game is missing",
    "The server does not have one of its files. Try again in a few minutes.",
  ]);
  assert.deepEqual(logged, ["ERROR while downloading, file map.sd7", error]);
  assert.deepEqual(snap.detail, []);
  assert.equal(snap.stages[0].state, "failed");
});

test("the history keeps the load's lines and the engine's, and counts them all", () => {
  const loading = createLoading({ log: () => {}, clock: () => 0 });
  loading.receive({ phase: "engine", log: ["Spring 2026"] });
  loading.stop();
  const { lines, count } = loading.history();
  assert.equal(count, 2);
  assert.equal(lines[0], "[engine] Spring 2026");
  assert.match(lines[1], /step: the engine is starting$/);
});

test("while the engine starts, its last load message shows under the step", () => {
  const model = downloading();
  receive(model, { phase: "engine" }, 20 * SECOND);
  receive(
    model,
    { log: ['[f=-000001] [LoadScreen::SetLoadMessage] text="Loading SMF"'] },
    21 * SECOND,
  );
  assert.deepEqual(snapshot(model, 22 * SECOND).detail, ["Loading SMF"]);
  const colored = "\u001b[90m[t=00:00:05.2][f=-000001] \u001b[33mWarning: [CCEG::Load] unknown";
  assert.equal(engineLineText(colored), "");
  const internal = '[LoadScreen::SetLoadMessage] text="[PathManager::Init] using 4 threads"';
  assert.equal(engineLineText(internal), "");
  const long = `[LoadScreen::SetLoadMessage] text="${"x".repeat(150)}"`;
  assert.equal(engineLineText(long).length, 100);
});

test("the page's last load time is told when it is worth telling, and kept once loaded", () => {
  let now = 0;
  let kept = null;
  const memory = { last: () => 49_600, keep: (ms) => (kept = ms) };
  let shown = null;
  const loading = createLoading({
    show: (_text, snap) => (shown = snap),
    log: () => {},
    clock: () => now,
    memory,
  });
  loading.receive({ phase: "download" });
  assert.ok(shown.detail.includes(lastTimeLine(49_600)));
  assert.equal(lastTimeLine(49_600), "Last time this took about 50 s.");
  now = 31_000;
  loading.loaded();
  assert.equal(kept, 31_000);
});

test("only the first end of the load is kept, not the time playing after it", () => {
  let now = 0;
  const kept = [];
  const loading = createLoading({
    log: () => {},
    clock: () => now,
    memory: { last: () => null, keep: (ms) => kept.push(ms) },
  });
  now = 20_000;
  loading.loaded();
  now = 161_000;
  loading.loaded();
  assert.deepEqual(kept, [20_000]);
});

test("once playing, the text is the frame, the speed and the engine's memory", () => {
  const model = createModel(0);
  const progress = { frame: 300, lastFrame: 12112, fps: 1500, memoryBytes: 3 * 1024 ** 3 };
  receive(model, { progress }, SECOND);
  assert.equal(
    render(model, SECOND),
    "frame 300 of 12112, 1500 frames/s (x50.0), wasm memory 3072 MiB",
  );
});

test("a start with too little storage is told in words, and the log keeps the error", () => {
  const model = downloading();
  const error = `StorageShort: ${400 * MIB} bytes needed`;
  const logged = receive(model, { error, step: "content" }, 2 * SECOND);
  const [title, text] = snapshot(model, 2 * SECOND).error;
  assert.equal(title, "Not enough space for the game");
  assert.match(text, /about 400 MB/);
  assert.ok(logged.includes(error));
});

test("more received than estimated raises the size to download", () => {
  const model = downloading();
  receive(model, planOf(3 * MB), 1 * SECOND);
  receive(model, { progress: batch({ plannedBytes: 0, receivedBytes: 4 * MB }) }, 2 * SECOND);
  assert.match(render(model, 2 * SECOND), /received 4\.0 of about 4\.0 MB, 100%/);
});
