import assert from "node:assert/strict";
import { test } from "node:test";
import { REDUCED_SETTINGS } from "../replay/engine-fs.mjs";
import { judgedRun, viewerOptions, viewerSettings } from "./options.mjs";

const optionsOf = (query, storage = null) => viewerOptions(new URLSearchParams(query), storage);

// A device that chose `renderer` in the advanced section.
const deviceChose = (renderer) => ({
  getItem: (key) => (key === "bar-web.renderer" ? renderer : null),
});

test("the renderer: the address's, else this device's choice, else automatic", () => {
  assert.equal(optionsOf("").renderer, null);
  assert.equal(optionsOf("", deviceChose("webgl2")).renderer, "webgl2");
  assert.equal(optionsOf("renderer=webgpu", deviceChose("webgl2")).renderer, "webgpu");
  assert.equal(optionsOf("", deviceChose("webgl2")).rendererChoice, "webgl2");
});

test("the viewer runs the engine with the reduced settings by default", () => {
  assert.equal(optionsOf("").engineDefaults, false);
  assert.deepEqual(viewerSettings(optionsOf("sync=1&lobby=1")), {
    ...REDUCED_SETTINGS,
    RenderInterfaceDrawWorld: "0",
  });
});

test("the replay's lobby wait is read at once unless lobby=1", () => {
  assert.equal(viewerSettings(optionsOf("sync=1")).RenderInterfaceSkipLobby, "1");
  assert.equal(viewerSettings(optionsOf("")).RenderInterfaceSkipLobby, "1");
  assert.equal(viewerSettings(optionsOf("lobby=1")).RenderInterfaceSkipLobby, undefined);
});

test("settings=engine runs the engine with its own defaults", () => {
  assert.equal(optionsOf("settings=engine").engineDefaults, true);
  assert.deepEqual(viewerSettings(optionsOf("settings=engine&sync=1&lobby=1")), {
    RenderInterfaceDrawWorld: "0",
  });
});

test("the page draws, the engine does not draw its world itself", () => {
  assert.equal(viewerSettings(optionsOf("")).RenderInterfaceDrawWorld, "0");
  assert.equal(viewerSettings(optionsOf("enginedraw=1")).RenderInterfaceDrawWorld, undefined);
});

test("workers=N sets the engine's thread pool", () => {
  assert.equal(viewerSettings(optionsOf("workers=2")).WorkerThreadCount, "2");
  assert.equal(viewerSettings(optionsOf("")).WorkerThreadCount, undefined);
});

test("without sync=1 the viewer turns LuaUI off and checks no sync", () => {
  assert.equal(optionsOf("").sync, false);
  assert.deepEqual(viewerSettings(optionsOf("lobby=1")), {
    ...REDUCED_SETTINGS,
    RenderInterfaceDrawWorld: "0",
    RenderInterfaceLuaUI: "0",
  });
  assert.deepEqual(viewerSettings(optionsOf("settings=engine&lobby=1")), {
    RenderInterfaceDrawWorld: "0",
    RenderInterfaceLuaUI: "0",
  });
});

const unchecked = {
  exit: { code: 0 },
  sync: { ok: false, problems: ["demo checksums matched 0 of 404"] },
  error: "demo checksums matched 0 of 404",
};

test("the LuaUI is the stub for a replay and BAR's panels for a skirmish, unless luaui= says", () => {
  assert.equal(optionsOf("").luaUI, "stub");
  assert.equal(optionsOf("skirmish=1").luaUI, "barui");
  assert.equal(optionsOf("skirmish=1&luaui=full").luaUI, "full");
  assert.equal(optionsOf("luaui=whitelist").luaUI, "whitelist");
});

test("a skirmish's LuaUI stays on after the load", () => {
  assert.equal(viewerSettings(optionsOf("skirmish=1")).RenderInterfaceLuaUI, undefined);
  assert.equal(viewerSettings(optionsOf("")).RenderInterfaceLuaUI, "0");
});

test("without the sync check the run is not judged by its checksums", () => {
  const judged = judgedRun(unchecked, optionsOf(""));
  assert.deepEqual(judged.sync, { checked: false });
  assert.equal(judged.error, undefined);
});

test("without the sync check the engine's own problems still count", () => {
  const failed = {
    ...unchecked,
    exit: { code: 1 },
    error: "engine exit code 1; demo checksums matched 0 of 404",
  };
  assert.equal(judgedRun(failed, optionsOf("")).error, "engine exit code 1");
});

test("with sync=1 the worker's verdict stands", () => {
  assert.equal(judgedRun(unchecked, optionsOf("sync=1")), unchecked);
});

test("features and health bars are drawn unless turned off", () => {
  assert.deepEqual([optionsOf("").features, optionsOf("").bars], [true, true]);
  assert.deepEqual([optionsOf("features=0").features, optionsOf("bars=0").bars], [false, false]);
});

test("a replay page's default LuaUI applies unless the address asks for sync", () => {
  const withDefault = (query) =>
    viewerOptions(new URLSearchParams(query), null, { luaUI: "barui" }).luaUI;
  assert.equal(withDefault(""), "barui");
  assert.equal(withDefault("luaui=stub"), "stub");
  assert.equal(withDefault("sync=1"), "stub");
});

test("the short help shows by itself on a first visit, not in a measured run nor with help=0", () => {
  assert.equal(optionsOf("").help, "first");
  assert.equal(optionsOf("help=0").help, "menu");
  assert.equal(optionsOf("check=1").help, "menu");
});

test("options default to drawing and watching, without checks", () => {
  assert.deepEqual(viewerOptions(new URLSearchParams("")), {
    draw: true,
    hud: true,
    select: [],
    viewAllyTeam: -1,
    bc: true,
    models: true,
    pieces: true,
    shots: true,
    features: true,
    bars: true,
    icons: true,
    builds: true,
    ground: true,
    quality: null,
    rendererChoice: "auto",
    renderer: null,
    engineDefaults: false,
    workers: null,
    engineDraws: false,
    sync: false,
    skirmish: false,
    background: null,
    luaUI: "stub",
    realTimeLobby: false,
    speed: 0,
    deadlineSeconds: null,
    help: "first",
  });
});

test("options are read from the address", () => {
  const options = viewerOptions(
    new URLSearchParams(
      "draw=0&bc=0&models=0&pieces=0&shots=0&features=0&bars=0&icons=0&builds=0&ground=0&quality=high&renderer=webgl2&settings=engine&workers=3&enginedraw=1&sync=1&speed=20&deadline=600",
    ),
  );
  assert.deepEqual(options, {
    draw: false,
    hud: true,
    select: [],
    viewAllyTeam: -1,
    bc: false,
    models: false,
    pieces: false,
    shots: false,
    features: false,
    bars: false,
    icons: false,
    builds: false,
    ground: false,
    quality: "high",
    rendererChoice: "webgl2",
    renderer: "webgl2",
    engineDefaults: true,
    workers: 3,
    engineDraws: true,
    sync: true,
    skirmish: false,
    background: null,
    luaUI: "stub",
    realTimeLobby: false,
    speed: 20,
    deadlineSeconds: 600,
    help: "menu",
  });
});

test("a bad number is refused", () => {
  assert.throws(() => viewerOptions(new URLSearchParams("speed=-1")), /not a whole number/);
});
