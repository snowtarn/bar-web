// The viewer page's address options. The checks (check=, capture=, at=, bench=, ...) are in
// tests/browser/pages/viewer/options.mjs.
//   replay=L, source=S  the replay (player/replay/entry.mjs)
//   draw=0         run the engine and the exporter but draw nothing
//   hud=0          without the viewer's own interface (minimap, info)
//   select=ID,...  select these units (when they exist)
//   view=A         ally team A's view once the viewer draws (default: all)
//   bc=0           decode the map and model textures instead of using BC
//   models=0, pieces=0, shots=0, features=0, bars=0, icons=0, builds=0, ground=0  leave it out
//   scale=S        the render scale: auto or canvas pixels per CSS pixel; default the menu's
//   renderer=R     webgpu, webgl2 or auto; default this device's choice (gear, Advanced)
//   quality=P      low, medium or high; default the renderer's DEFAULT_PRESET
//   sync=1         check sync with the logger widget; without it LuaUI is off once loaded
//   enginedraw=1   the engine also draws its own world
//   workers=N      the engine's thread pool (WorkerThreadCount)
//   settings=engine  the engine's own default settings instead of REDUCED_SETTINGS
//   lobby=1        play the replay's lobby wait in real time (default: read at once)
//   speed=N        playback speed N through the render interface once the engine runs
//   deadline=S     report after S seconds even if the replay has not ended
//   skirmish=1     a live game against SimpleAI on the replay's game and map
//   background=M   model fetch order: needed or plan (replay/background-plan.mjs)
//   luaui=M        stub, whitelist, barui or full (replay/luaui-mode.mjs)

import { rendererSetting } from "../../../renderer/ts/scene/dist/index.js";
import { REDUCED_SETTINGS } from "../replay/engine-fs.mjs";
import { luaUIMode } from "../replay/luaui-mode.mjs";
import { helpMode } from "../ui/help-model.mjs";
import { rendererStart } from "../ui/settings.mjs";

export function viewerOptions(params, storage, defaults = {}) {
  const rendererChoice = rendererStart(params, storage);
  return {
    draw: params.get("draw") !== "0",
    hud: params.get("hud") !== "0",
    select: wholes(params.get("select")),
    viewAllyTeam: params.has("view") ? whole(params.get("view")) : -1,
    bc: params.get("bc") !== "0",
    models: params.get("models") !== "0",
    pieces: params.get("pieces") !== "0",
    shots: params.get("shots") !== "0",
    features: params.get("features") !== "0",
    bars: params.get("bars") !== "0",
    icons: params.get("icons") !== "0",
    builds: params.get("builds") !== "0",
    ground: params.get("ground") !== "0",
    quality: params.get("quality"),
    rendererChoice,
    renderer: rendererSetting(rendererChoice),
    engineDefaults: params.get("settings") === "engine",
    workers: params.has("workers") ? whole(params.get("workers")) : null,
    engineDraws: params.get("enginedraw") === "1",
    sync: params.get("sync") === "1",
    skirmish: params.get("skirmish") === "1",
    background: params.get("background"),
    luaUI: luaUIMode(params.get("luaui"), defaultLuaUI(params, defaults)),
    realTimeLobby: params.get("lobby") === "1",
    speed: params.has("speed") ? whole(params.get("speed")) : 0,
    deadlineSeconds: params.has("deadline") ? whole(params.get("deadline")) : null,
    help: helpMode(params, { automated: globalThis.navigator?.webdriver === true }),
  };
}

function defaultLuaUI(params, defaults) {
  if (params.get("skirmish") === "1") return "barui";
  return params.get("sync") === "1" ? "stub" : (defaults.luaUI ?? "stub");
}

// (engine: RenderInterfaceLuaUI)
const NO_SYNC_CHECK_SETTINGS = { RenderInterfaceLuaUI: "0" };

// LuaUI's screen drawing, which BAR's panels need, goes on (engine: RenderInterfaceDrawWorld).
const NO_ENGINE_WORLD_DRAWING = { RenderInterfaceDrawWorld: "0" };

// (engine: RenderInterfaceSkipLobby)
const SKIP_LOBBY_SETTINGS = { RenderInterfaceSkipLobby: "1" };

// The manifest's settings override these key by key.
export function viewerSettings(options) {
  const memory = options.engineDefaults ? {} : REDUCED_SETTINGS;
  const lobby = options.realTimeLobby ? {} : SKIP_LOBBY_SETTINGS;
  const workers = options.workers == null ? {} : { WorkerThreadCount: String(options.workers) };
  const drawing = options.engineDraws ? {} : NO_ENGINE_WORLD_DRAWING;
  const base = { ...memory, ...lobby, ...workers, ...drawing };
  return options.sync || options.luaUI !== "stub" ? base : { ...base, ...NO_SYNC_CHECK_SETTINGS };
}

// Without the sync check there are no checksums (no logger widget), so the worker's verdict on
// them is dropped.
export function judgedRun(done, options) {
  if (options.sync || !done?.sync) return done;
  const syncProblems = new Set(done.sync.problems ?? []);
  const others = (done.error ?? "").split("; ").filter((p) => p !== "" && !syncProblems.has(p));
  const { error, ...rest } = done;
  const judged = { ...rest, sync: { checked: false } };
  if (others.length > 0) judged.error = others.join("; ");
  return judged;
}

export function wholes(text) {
  return (text ?? "")
    .split(",")
    .filter((s) => s !== "")
    .map(whole);
}

export function whole(text) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`not a whole number: ${text}`);
  return value;
}
