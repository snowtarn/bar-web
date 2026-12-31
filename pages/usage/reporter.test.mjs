import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeEnv, fakePlayer, REPLAY } from "./fake-page.mjs";
import { toldTries } from "./file-tries.mjs";
import { HEARTBEAT_MS, Reporter } from "./reporter.mjs";
import {
  noteCame,
  noteLeaveQuestion,
  noteStep,
  sampling,
  tellGameTime,
  track,
  trackError,
} from "./track.mjs";
import { BEACON } from "./web-analytics.mjs";

const URL = "https://site.example/v1/logs";

// A sound that can be muted, and tells its listeners.
function fakeSound() {
  const listeners = [];
  return {
    silent: false,
    muted: false,
    onChange: (listener) => listeners.push(listener),
    mute(on) {
      this.muted = on;
      for (const listener of listeners) listener();
    },
  };
}

// A reporter sending to URL, with a player and a viewer attached and the first picture drawn.
function watching() {
  const page = fakeEnv();
  const reporter = new Reporter(page.env, "watch", "0123456789abcdef");
  reporter.send(URL);
  const player = fakePlayer();
  reporter.attachPlayer(player);
  reporter.attachViewer({}, { choice: { renderer: "webgpu" } });
  reporter.attachProfile(() => "low");
  reporter.attachSound(fakeSound());
  reporter.firstPicture(950);
  return { ...page, reporter, player };
}

const watchesOf = async (sent) =>
  (await sent()).flatMap((b) => b.events).filter((e) => e.name === "watch");
const names = (batches) => batches.flatMap((b) => b.events.map((e) => e.name));

test("the opening goes at once, with the page's context", async () => {
  const { sent } = watching();
  const [batch] = await sent();
  assert.equal(batch.url, URL);
  assert.equal(batch.session, "0123456789abcdef");
  assert.deepEqual(batch.context, {
    cores: 4,
    pixel_ratio: 2,
    page: "watch",
    replay: REPLAY,
    renderer: "webgpu",
    profile: "low",
    connection: "unknown",
    input: "mouse",
    seq: 0,
  });
  assert.deepEqual(names([batch]), ["start", "entry", "open", "first_picture"]);
  assert.deepEqual(batch.events[1], { name: "entry", nav: "navigate", from: "none" });
  assert.deepEqual(batch.events[3], { name: "first_picture", ms: 950, mbit: 12.3 });
});

test("files asked for again are told, from before the reporter and since", async () => {
  const page = fakeEnv();
  const recovered = (what) => ({ what, outcome: "recovered", tries: 1 });
  toldTries(page.env.window).push(recovered("script"));
  new Reporter(page.env, "watch", "0123456789abcdef").send(URL);
  toldTries(page.env.window).push(recovered("style"));
  page.tick();
  const events = (await page.sent()).flatMap((b) => b.events);
  const retries = events.filter((e) => e.name === "file_retry");
  assert.deepEqual(
    retries.map((e) => e.what),
    ["script", "style"],
  );
});

test("a heartbeat says the time watched, where, and the seeks since the last", async () => {
  const { sent, tick, clock, player } = watching();
  clock.now = 30_000;
  player.frame = 900;
  player.seeks = 3;
  tick();
  const [watch] = await watchesOf(sent);
  assert.deepEqual(watch, {
    name: "watch",
    seconds: 30,
    video: 30,
    position: 30,
    speed: 1,
    seeks: 2,
    sound: "on",
    hidden: false,
    mbit: 12.3,
    kb: 0,
  });
});

test("the heartbeat is a minute", () => {
  assert.equal(HEARTBEAT_MS, 60_000);
});

test("a heartbeat with nothing watched sends nothing", async () => {
  const { sent, tick, player } = watching();
  player.connection.set({ paused: true });
  tick();
  assert.deepEqual(await watchesOf(sent), []);
});

test("hiding the page sends the last time watched", async () => {
  const { sent, hide, clock } = watching();
  clock.now = 5_000;
  hide();
  const [last] = await watchesOf(sent);
  assert.equal(last.name, "watch");
  assert.equal(last.hidden, true);
  assert.equal(last.seconds, 5);
});

test("an error is sent with its details and the page's state; repeats only as a count", async () => {
  const { sent, reporter, hide, clock } = watching();
  clock.now = 12_000;
  for (let i = 0; i < 30; i++) reporter.addError({ kind: "rejection" }, new TypeError(`bad ${i}`));
  hide();
  const events = (await sent()).flatMap((b) => b.events);
  const errors = events.filter((e) => e.name === "error");
  assert.equal(errors.length, 1);
  const [error] = errors;
  assert.deepEqual(
    [error.kind, error.class, error.message, error.state, error.position, error.since],
    ["rejection", "TypeError", "bad 0", "shown", 0, 12],
  );
  assert.match(error.stack, /reporter\.test\.mjs/);
  const [repeat] = events.filter((e) => e.name === "error_repeat");
  assert.deepEqual([repeat.sig, repeat.count], [error.sig, 29]);
});

test("a resource that failed names its element and path", async () => {
  const { sent, reporter, hide } = watching();
  reporter.addError({
    kind: "resource-error",
    tag: "IMG",
    url: "https://site.example/m/a.png?v=1",
  });
  hide();
  const [error] = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "error");
  assert.deepEqual([error.kind, error.tag, error.path], ["resource", "img", "/m/a.png"]);
});

// The address Cloudflare's own injection of the beacon uses.
const INJECTED_BEACON = `${BEACON}/vcd15cbe7772f49c399c6a5babf22c1241717689176015`;

test("the analytics beacon a blocker refused is one blocked event, not an error", async () => {
  const { sent, reporter, hide } = watching();
  for (const url of [INJECTED_BEACON, BEACON])
    reporter.addError({ kind: "resource-error", tag: "SCRIPT", url });
  hide();
  const events = (await sent()).flatMap((b) => b.events);
  assert.deepEqual(
    events.filter((e) => e.name === "blocked" || e.name === "error").map((e) => [e.name, e.what]),
    [["blocked", "web_analytics"]],
  );
});

test("an error the page caught itself is reported with the engine's last lines", async () => {
  const { sent, reporter, hide } = watching();
  reporter.attachLog(() => ["engine: loading", "engine: fatal"]);
  trackError("engine", new Error("the engine stopped"), { worker: "sim" });
  hide();
  const [error] = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "error");
  assert.deepEqual(
    [error.kind, error.worker, error.log],
    ["engine", "sim", "engine: loading\nengine: fatal"],
  );
});

test("a lost device is an error, and the viewer's own handler still runs", async () => {
  const { reporter, sent, hide } = watching();
  const told = [];
  const viewer = { onLost: (lost) => told.push(lost) };
  reporter.attachViewer(viewer, { choice: { renderer: "webgl2" } });
  viewer.onLost({ reason: "destroyed" });
  hide();
  assert.equal(told.length, 1);
  assert.ok((await sent()).flatMap((b) => b.events).some((e) => e.kind === "device-lost"));
});

test("stopped, it sends nothing more", async () => {
  const { reporter, sent, tick, hide, clock } = watching();
  reporter.stop();
  clock.now = 60_000;
  tick();
  hide();
  assert.equal((await sent()).length, 1);
});

test("ten seconds played is a view, sent at once and once", async () => {
  const { sent, clock, player, reporter } = watching();
  clock.now = 11_000;
  player.connection.set({ throughputMbit: 13 });
  clock.now = 30_000;
  player.connection.set({ throughputMbit: 14 });
  reporter.heartbeat(false);
  const views = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "view");
  assert.equal(views.length, 1);
  assert.equal(
    (await sent()).findIndex((b) => b.events.some((e) => e.name === "view")),
    1,
  );
});

test("an action the page tracks is an event, if the catalogue has it and it fits", async () => {
  const { sent, hide } = watching();
  track("panel", { item: "chat", open: true });
  track("panel", { item: "not a panel", open: true });
  track("not_an_event", {});
  hide();
  const events = (await sent()).flatMap((b) => b.events);
  const panels = events.filter((e) => e.name === "panel");
  assert.deepEqual(panels, [{ name: "panel", item: "chat", open: true }]);
});

test("muting and unmuting are events; a change that is not the mute is not", async () => {
  const page = watching();
  const sound = fakeSound();
  page.reporter.attachSound(sound);
  sound.mute(false);
  sound.mute(true);
  sound.mute(false);
  page.hide();
  const states = (await page.sent()).flatMap((b) => b.events).filter((e) => e.name === "sound");
  assert.deepEqual(states, [
    { name: "sound", state: "off" },
    { name: "sound", state: "on" },
  ]);
});

test("the camera's distance is sampled at the heartbeat, when it changed by a tenth", async () => {
  const page = watching();
  const camera = { distance: 1000 };
  page.reporter.attachViewer({ camera }, { choice: {} });
  page.tick();
  camera.distance = 1050;
  page.tick();
  camera.distance = 1300;
  page.tick();
  page.hide();
  const zooms = (await page.sent()).flatMap((b) => b.events).filter((e) => e.name === "zoom");
  assert.deepEqual(
    zooms.map((e) => e.distance),
    [1000, 1300],
  );
});

test("a page load sends no more than its caps", async () => {
  const page = watching();
  for (let i = 0; i < 400; i++) page.reporter.add("graph", { metric: "damage" });
  page.clock.now += 60_000; // a minute's byte budget of its own
  page.reporter.flush();
  const graphs = (await page.sent()).flatMap((b) => b.events).filter((e) => e.name === "graph");
  assert.equal(graphs.length, 200);
});

test("a sampled measurement is taken at each heartbeat, and no more once stopped", async () => {
  const page = fakeEnv();
  const reporter = new Reporter(page.env, "engine", "0123456789abcdef");
  reporter.send(URL);
  let seconds = 0;
  const stop = sampling(() => {
    seconds += 60;
    track("skirmish_progress", { seconds, desync: false });
  });
  page.tick();
  page.tick();
  stop();
  page.tick();
  page.hide();
  const progress = (await page.sent())
    .flatMap((b) => b.events)
    .filter((e) => e.name === "skirmish_progress");
  assert.deepEqual(
    progress.map((e) => e.seconds),
    [60, 120],
  );
});

test("the heartbeat says how smoothly the page drew, with the scale and the speeds", async () => {
  const { sent, tick, draw, reporter } = watching();
  reporter.viewer.renderScale = { ratio: 0.75 };
  reporter.viewer.playback = { wantedSpeed: 2, speedFactor: 1.5 };
  draw(91, 16.7);
  draw(10, 40);
  tick();
  const [perf] = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "perf");
  assert.deepEqual(perf, {
    name: "perf",
    frames: 100,
    frame_ms: 16,
    frame_p95: 40,
    scale: 0.75,
    dpr: 2,
    speed: 2,
    actual: 1.5,
  });
});

test("hiding says leave once with the time watched; showing again says how long it was away", async () => {
  const { sent, hide, show, clock, env, player } = watching();
  clock.now = 20_000;
  hide();
  player.connection.set({ visible: false });
  hide();
  clock.now = 27_000;
  show();
  player.connection.set({ visible: true });
  clock.now = 30_000;
  env.window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
  const events = (await sent())
    .flatMap((b) => b.events)
    .filter((e) => ["leave", "back"].includes(e.name));
  assert.deepEqual(events, [
    { name: "leave", why: "hidden", seconds: 20, video: 0, position: 0, since: 20 },
    { name: "back", away: 7 },
    { name: "leave", why: "unload", seconds: 23, video: 0, position: 0, since: 30 },
  ]);
});

test("a tab opened behind another says how long it was until it was first shown", async () => {
  const { env, sent, show, hide, clock } = fakeEnv();
  env.document.hidden = true;
  new Reporter(env, "engine", "0123456789abcdef").send(URL);
  clock.now = 9000;
  show();
  hide();
  const events = (await sent()).flatMap((b) => b.events);
  assert.deepEqual(
    events.filter((e) => e.name === "back"),
    [{ name: "back", away: 9 }],
  );
});

test("a seek says how it was asked for, from the input just before", async () => {
  const { sent, hide, env } = watching();
  const onTimeline = { closest: () => ({}) };
  env.document.dispatchEvent(Object.assign(new Event("pointerdown"), { pretend: true }));
  track("seek", { from: 10, to: 300, ms: 450 });
  const press = new Event("pointerdown");
  Object.defineProperty(press, "target", { value: onTimeline });
  env.document.dispatchEvent(press);
  track("seek", { from: 300, to: 20, ms: 200 });
  track("seek", { from: 0, to: 60, ms: 900, via: "link" });
  hide();
  const seeks = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "seek");
  assert.deepEqual(
    seeks.map((s) => s.via),
    ["control", "timeline", "link"],
  );
});

test("the batches name the site's release and a test tool's browser", async () => {
  const page = fakeEnv({ navigator: { webdriver: true } });
  const reporter = new Reporter(page.env, "landing", "0123456789abcdef", { release: "LQWIHOWN" });
  reporter.send(URL);
  reporter.flush();
  const [batch] = await page.sent();
  assert.deepEqual([batch.context.release, batch.context.automated], ["LQWIHOWN", true]);
});

test("a batch unanswered when the page is hidden is stored and sent again on the next page load", async () => {
  const page = fakeEnv();
  page.env.net.fetch = () => new Promise(() => {}); // the page goes before any answer
  const reporter = new Reporter(page.env, "watch", "0123456789abcdef");
  reporter.send(URL);
  page.hide();
  const next = fakeEnv();
  next.env.storage = page.env.storage;
  new Reporter(next.env, "watch", "fedcba9876543210").send(URL);
  const resent = await next.sent();
  assert.deepEqual(
    resent.map((b) => [b.session, b.context.seq]),
    [["0123456789abcdef", 0]],
  );
});

test("the batches carry the visitor id the reporter was given, and none otherwise", async () => {
  const given = fakeEnv();
  const reporter = new Reporter(given.env, "watch", "0123456789abcdef", {
    visitor: "fedcba9876543210",
  });
  reporter.send(URL);
  reporter.flush();
  assert.equal((await given.sent())[0].context.visitor, "fedcba9876543210");
  const none = fakeEnv();
  const plain = new Reporter(none.env, "watch", "0123456789abcdef");
  plain.send(URL);
  plain.flush();
  assert.equal("visitor" in (await none.sent())[0].context, false);
});

test("long frames count while hidden too, each saying how the page's visibility was", async () => {
  const { env, clock, sent, hide, show, tick, longFrame } = fakeEnv({ observes: true });
  const reporter = new Reporter(env, "landing", "0123456789abcdef");
  reporter.send(URL);
  clock.now = 2000;
  hide();
  clock.now = 5000;
  show();
  longFrame({ startTime: 1000, duration: 1010, blockingDuration: 0 }); // begun shown, hidden in it
  longFrame({ startTime: 3000, duration: 1010, blockingDuration: 0 }); // all hidden
  longFrame({ startTime: 6000, duration: 1500, blockingDuration: 1450 }); // all shown
  tick();
  const stalls = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "stall");
  assert.deepEqual(
    stalls.map((s) => [s.kind, s.ms, s.hidden, s.shifts]),
    [
      ["late-frame", 1010, false, 1],
      ["late-frame", 1010, true, 0],
      ["held-frame", 1500, false, 0],
    ],
  );
});

// The stalls that a page with a game `seconds` old sends after `act`.
async function stallsInGame(seconds, act) {
  const page = fakeEnv({ observes: true });
  const reporter = new Reporter(page.env, "engine", "0123456789abcdef");
  reporter.send(URL);
  tellGameTime(() => seconds);
  act(page);
  tellGameTime(null);
  page.tick();
  return (await page.sent()).flatMap((b) => b.events).filter((e) => e.name === "stall");
}

test("a stall in a game says the game's time", async () => {
  const [frame, wait] = await stallsInGame(75, ({ longFrame }) => {
    longFrame({ startTime: 1000, duration: 1500, blockingDuration: 1450 });
    track("stall", { kind: "file-wait", ms: 700, file: "scripts/units/cormex.cob" });
  });
  assert.deepEqual([frame.kind, frame.position], ["held-frame", 75]);
  assert.deepEqual([wait.kind, wait.position], ["file-wait", 75]);
  assert.equal(wait.file, "scripts/units/cormex.cob");
});

test("the browser's question before leaving is told from a freeze", async () => {
  const stalls = await stallsInGame(75, ({ longFrame }) => {
    noteLeaveQuestion(1200);
    longFrame({ startTime: 1000, duration: 1500, blockingDuration: 1450 });
    longFrame({ startTime: 4000, duration: 1500, blockingDuration: 1450 });
  });
  assert.deepEqual(
    stalls.map((s) => s.kind),
    ["question", "held-frame"],
  );
});

test("a long frame after the load failed is no stall: nothing plays", async () => {
  const { env, sent, tick, longFrame } = fakeEnv({ observes: true });
  const reporter = new Reporter(env, "watch", "0123456789abcdef");
  reporter.send(URL);
  reporter.failed(new Error("no renderer"));
  longFrame({ startTime: 1000, duration: 1010, blockingDuration: 0 });
  tick();
  const names = (await sent()).flatMap((b) => b.events).map((e) => e.name);
  assert.equal(names.includes("error"), true);
  assert.equal(names.includes("stall"), false);
});

// A skirmish page's reporter, its game loading at `step`.
function skirmishLoading(step) {
  const page = fakeEnv();
  const reporter = new Reporter(page.env, "engine", "0123456789abcdef");
  reporter.send(URL);
  noteStep(step);
  return { ...page, reporter };
}

const leavesOf = async (sent) =>
  (await sent()).flatMap((b) => b.events).filter((e) => e.name === "leave");

test("leaving before the first picture says which step the load was in", async (t) => {
  t.after(() => noteStep(null));
  const { sent, hide } = skirmishLoading("download");
  hide();
  const [leave] = await leavesOf(sent);
  assert.equal(leave.step, "download");
});

test("leaving before the first picture says how much had come, to a tenth of a megabyte", async (t) => {
  t.after(() => noteStep(null));
  const { sent, hide } = skirmishLoading("download");
  noteCame(3_140_000);
  hide();
  assert.equal((await leavesOf(sent))[0].mb, 3.1);
});

test("a load that a file ended names the file's host alone", async (t) => {
  t.after(() => noteStep(null));
  const { sent, reporter } = skirmishLoading("download");
  reporter.failed(Object.assign(new Error("a.pack: HTTP 404"), { host: "data.example" }));
  reporter.flush();
  const events = (await sent()).flatMap((b) => b.events);
  assert.equal(events.find((e) => e.name === "error").host, "data.example");
});

test("a skirmish's first picture ends its load: a leave has no step, an error says shown", async (t) => {
  t.after(() => noteStep(null));
  const { sent, reporter, hide } = skirmishLoading("simulate");
  noteCame(5e6);
  track("skirmish_loaded", { ms: 40_000 });
  reporter.addError({ kind: "rejection" }, new TypeError("bad"));
  hide();
  const events = (await sent()).flatMap((b) => b.events);
  const { step, mb } = events.find((e) => e.name === "leave");
  assert.deepEqual([step, mb], [undefined, undefined]);
  assert.equal(events.find((e) => e.name === "error").state, "shown");
});

// The page's window resized to `innerWidth` by `innerHeight`.
function resize(env, innerWidth, innerHeight) {
  Object.assign(env.window, { innerWidth, innerHeight });
  env.window.dispatchEvent(new Event("resize"));
}

test("the start says the viewport's orientation and width class", async () => {
  const { sent, hide } = watching();
  hide();
  const start = (await sent()).flatMap((b) => b.events).find((e) => e.name === "start");
  assert.deepEqual(start, { name: "start", orientation: "landscape", width: "expanded" });
});

test("a turn between portrait and landscape is told once, with the page's state", async () => {
  const { sent, hide, env } = watching();
  resize(env, 390, 844);
  resize(env, 390, 700); // still portrait
  resize(env, 844, 390);
  hide();
  const turns = (await sent()).flatMap((b) => b.events).filter((e) => e.name === "turn");
  assert.deepEqual(turns, [
    { name: "turn", to: "portrait", width: "compact", state: "shown" },
    { name: "turn", to: "landscape", width: "expanded", state: "shown" },
  ]);
});
