import assert from "node:assert/strict";
import { test } from "node:test";
import { beginEarly } from "./early-run.mjs";

globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame ??= clearTimeout;

const camera = () => ({ target: new Float64Array(3), yaw: 0, pitch: 1, distance: 100 });
function fakeViewer() {
  let drawn = 0;
  return {
    camera: camera(),
    cameraMoved() {},
    get framesDrawn() {
      return drawn++;
    },
  };
}

// The run with a layer whose player chose `choice`; `log` tells what happened to it.
function begin({ choice = { place: null, ready: false }, early = {} } = {}) {
  const log = [];
  const told = []; // for the usage statistics
  const layer = {
    viewer: fakeViewer(),
    choice: () => choice,
    pressed: () => false,
    showLoad: (snap) => log.push(snap.step),
    stop: () => log.push("stop"),
    leave: () => log.push("leave"),
  };
  const phases = [];
  const run = beginEarly(
    { source: {}, setup: { map: { name: "Pinewood" } } },
    {
      loadScreen: { hide: (on) => log.push(on ? "hide" : "show") },
      phases,
      onShown: () => told.push("shown"),
      onHandedOver: (choice) => told.push(choice),
      read: async () => early,
      start: async () => layer,
      parent: null,
    },
  );
  return { run, log, told, phases, layer };
}

// The engine once it lets the player place.
function engine() {
  const sent = [];
  let starts = [];
  return {
    sent,
    async query(request) {
      if (request === "startboxes") return { placing: true, team: 0, starts };
      sent.push(request);
      const [name, x, z] = request.split(" ");
      if (name === "place") starts = [{ team: 0, x: Number(x), z: Number(z) }];
      return { ok: true };
    },
  };
}

const handOver = (run, query, viewer = fakeViewer()) =>
  run.handOver({ viewer, query, cardShown: () => true });

test("the map takes the loading screen's place, and hears of the load", async () => {
  const { run, log, phases } = begin();
  await run.begun;
  run.update({ step: "map" });
  assert.deepEqual(log, ["hide", "map"]);
  assert.equal(phases[0].phase, "early-map");
  assert.equal(run.settle(), true);
});

test("the start and Ready go to the engine, and the camera stays where it was", async () => {
  const { run, log, told, layer } = begin({ choice: { place: [600, 1500], ready: true } });
  await run.begun;
  layer.viewer.camera.distance = 777;
  const viewer = fakeViewer();
  const { query, sent } = engine();
  await handOver(run, query, viewer);
  assert.deepEqual([...new Set(sent)], ["place 600 1500", "ready"]);
  assert.equal(viewer.camera.distance, 777);
  assert.deepEqual(told, ["shown", { placed: true, ready: true, taken: true }]);
  assert.equal(log.at(-1), "leave");
});

test("a player still choosing goes on in the game's own card", async () => {
  const { run, log } = begin();
  await run.begun;
  const { query, sent } = engine();
  await handOver(run, query);
  assert.deepEqual(sent, []);
  assert.equal(log.at(-1), "leave");
});

test("a load that fails brings the loading screen back", async () => {
  const { run, log } = begin();
  await run.begun;
  run.update({ error: "no network" });
  assert.deepEqual(log, ["hide", "stop", "show"]);
  assert.equal(run.layer, null);
});

test("a map that comes after the engine is not shown", async () => {
  const { run, log } = begin();
  assert.equal(run.settle(), false);
  await run.begun;
  assert.deepEqual(log, []);
});

test("without an early map the load goes on as ever", async () => {
  const { run, log } = begin({ early: null });
  await run.begun;
  assert.equal(run.settle(), false);
  assert.deepEqual(log, []);
});
