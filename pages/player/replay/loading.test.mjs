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
// A batch of 100 files: 40 MiB (5 files) stored already, 95 files and 100 MiB to download.
const batch = (over = {}) => ({
  phase: "download",
  batch: 1,
  files: 100,
  plannedFiles: 95,
  plannedBytes: 100 * MIB,
  downloadedFiles: 10,
  reusedFiles: 5,
  reusedBytes: 40 * MIB,
  downloadedBytes: 20 * MIB,
  receivedBytes: 20 * MIB,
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

test("before the first byte the plan says what is to be downloaded and what is stored", () => {
  const model = downloading();
  receive(model, { progress: batch({ receivedBytes: 0, downloadedFiles: 0 }) }, 2 * SECOND);
  const text = render(model, 3 * SECOND);
  assert.match(text, /100 MiB to download in 95 files \(40 MiB already stored\)/);
  assert.match(text, /received 0\.0 MiB of 100 MiB \(0%\), 0 of 95 files stored/);
  assert.match(text, /waiting for the first bytes/);
});

test("an estimated plan says about, and a stored one says nothing to download", () => {
  const model = downloading();
  receive(model, { progress: batch({ plannedEstimated: true }) }, 2 * SECOND);
  assert.match(render(model, 3 * SECOND), /about 100 MiB to download/);
  receive(model, { progress: batch({ batch: 2, plannedFiles: 0, plannedBytes: 0 }) }, 4 * SECOND);
  receive(model, { progress: batch({ plannedFiles: 0, plannedBytes: 0 }) }, 4 * SECOND);
  assert.match(render(model, 5 * SECOND), /nothing to download \(80 MiB already stored\)/);
});

test("the download counts the bytes received, files in flight included, against the total", () => {
  const model = downloading();
  receive(model, { progress: batch({ receivedBytes: 0 }) }, 10 * SECOND);
  receive(
    model,
    { progress: batch({ receivedBytes: 30 * MIB, downloadedBytes: 4 * MIB }) },
    12 * SECOND,
  );
  const text = render(model, 12 * SECOND);
  assert.match(text, /^downloading: 11\.0 s \(loading for 12\.0 s\)/);
  assert.match(text, /received 30 MiB of 100 MiB \(30%\), 10 of 95 files stored/);
  assert.match(text, /done: looking up the replay 1\.0 s/);
});

test("speed is shown now and on average, with the time left once enough has come", () => {
  const model = downloading();
  receive(model, { progress: batch({ receivedBytes: 0 }) }, 10 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 10 * MIB }) }, 12 * SECOND);
  assert.doesNotMatch(render(model, 12 * SECOND), /left/); // two seconds say little
  receive(model, { progress: batch({ receivedBytes: 40 * MIB }) }, 20 * SECOND);
  assert.match(
    render(model, 20 * SECOND),
    /speed: 3\.8 MiB\/s now, 4\.0 MiB\/s on average, about 20\.0 s left/,
  );
});

test("the batches add up: the engine's files, then the game's and map", () => {
  const model = downloading();
  receive(
    model,
    { progress: batch({ receivedBytes: 100 * MIB, downloadedFiles: 95 }) },
    10 * SECOND,
  );
  receive(
    model,
    {
      progress: batch({
        batch: 2,
        plannedFiles: 5,
        plannedBytes: 50 * MIB,
        receivedBytes: 0,
        downloadedFiles: 0,
        reusedBytes: 0,
      }),
    },
    11 * SECOND,
  );
  const text = render(model, 12 * SECOND);
  assert.match(text, /150 MiB to download in 100 files \(40 MiB already stored\)/);
  assert.match(text, /received 100 MiB of 150 MiB \(67%\), 95 of 100 files stored/);
});

test("a download that stops growing is called stuck, and the text keeps changing", () => {
  const model = downloading();
  receive(model, { progress: batch({ receivedBytes: 1 }) }, 10 * SECOND);
  receive(model, { progress: batch({ receivedBytes: 20 * MIB }) }, 11 * SECOND);
  const later = render(model, 31 * SECOND);
  assert.match(later, /no data for 20\.0 s: a request may be stuck/);
  assert.notEqual(later, render(model, 32 * SECOND)); // the clock moves even with no message
});

test("retries are shown", () => {
  const model = downloading();
  receive(model, { progress: batch({ retries: 2 }) }, 2 * SECOND);
  assert.match(render(model, 2 * SECOND), /retries so far: 2/);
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

test("a lazy start's plan says what comes ahead and that the rest comes when opened", () => {
  const model = downloading();
  receive(model, { phase: "content" }, 1 * SECOND);
  receive(model, { plan: { lazy: true, files: 1200, poolFiles: 17000 } }, 1 * SECOND);
  assert.match(
    render(model, 2 * SECOND),
    /1,200 game files and the map ahead, the game's other files as the engine opens them/,
  );
});

test("a whole game's plan says how many files it has", () => {
  const model = downloading();
  receive(model, { plan: { lazy: false, files: 3, poolFiles: 3 } }, 1 * SECOND);
  assert.match(render(model, 2 * SECOND), /the whole game: 3 files, and the map$/m);
});

test("the screen's snapshot has the stages, the step and the download's lines", () => {
  const model = downloading();
  receive(model, { progress: batch() }, 10 * SECOND);
  const snap = snapshot(model, 12 * SECOND);
  assert.equal(snap.step, "downloading");
  assert.equal(snap.elapsed, "11.0 s");
  assert.deepEqual(snap.stages.map((s) => s.state).slice(0, 2), ["active", "waiting"]);
  assert.match(snap.detail.join("\n"), /received 20 MiB of 100 MiB \(20%\), 10 of 95 files stored/);
  assert.equal(snap.error, null);
});

test("the snapshot of a failed load has the error's lines and no download lines", () => {
  const model = downloading();
  receive(model, { error: "HTTP 404", file: "map.sd7" }, 5 * SECOND);
  const snap = snapshot(model, 6 * SECOND);
  assert.deepEqual(snap.error, ["ERROR while downloading, file map.sd7", "HTTP 404"]);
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
  const more = { plannedBytes: 3 * MIB, receivedBytes: 4 * MIB, plannedEstimated: true };
  receive(model, { progress: batch(more) }, 2 * SECOND);
  assert.match(render(model, 2 * SECOND), /received 4\.0 MiB of about 4\.0 MiB \(100%\)/);
});
