import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyConfig,
  applyWidgetData,
  cameraSettingsOf,
  RANGE_WIDGETS,
  rangeWidgetFiles,
  rangeWidgetText,
  seedConfig,
  startQuality,
} from "./option-settings.mjs";

// A page to apply to: the range toggles on (those named off are off), and what was set.
function page({ off = [] } = {}) {
  const state = new Map(["attackrange", "defencerange", "sensorrange"].map((t) => [t, true]));
  for (const t of off) state.set(t, false);
  const set = [];
  const volumes = [];
  const viewer = { bars: { scale: 1, height: 1 }, iconRule: null };
  const opacities = {};
  const kinds = {};
  const folds = [];
  const input = {};
  const qualities = [];
  const minimapHeights = [];
  return {
    opacities,
    kinds,
    folds,
    input,
    minimapHeights,
    set,
    volumes,
    viewer,
    qualities,
    target: {
      sound: { setVolume: (name, value) => volumes.push([name, value]) },
      ranges: {
        isOn: (t) => state.get(t),
        set: (t, on) => {
          state.set(t, on);
          set.push([t, on]);
        },
        setOpacity: (kind, factor) => {
          opacities[kind] = factor;
        },
        defenceKind: (side, kind) => kinds[`${side}.${kind}`] !== false,
        setDefenceKind: (side, kind, on) => {
          kinds[`${side}.${kind}`] = on;
        },
      },
      input,
      minimapPanel: { show: (on) => folds.push(on) },
      minimap: { set: (value) => minimapHeights.push(value) },
      viewer,
      quality: (name) => qualities.push(name),
    },
  };
}

test("the window's minimap height sets the page's minimap", () => {
  const { target, minimapHeights } = page();
  applyConfig({ MinimapMaxHeight: "0.4" }, { MinimapMaxHeight: "0.32" }, target);
  applyConfig({ MinimapMaxHeight: "0.4" }, { MinimapMaxHeight: "0.4" }, target);
  assert.deepEqual(minimapHeights, [0.4]);
});

test("the window starts from the page's volumes and range toggles", () => {
  const ranges = { isOn: (t) => t !== "defencerange" };
  const config = seedConfig({
    sound: { master: 0.6, battle: 1, general: 0.5, interface: 1 },
    ranges,
  });
  assert.equal(config.snd_volmaster, "60");
  assert.equal(config.snd_volbattle_options, "100");
  assert.equal(config.snd_volgeneral, "50");
  assert.equal(config.BarWebAttackRange, "1");
  assert.equal(config.BarWebDefenceRange, "0");
});

test("the window's volumes set the page's", () => {
  const { target, volumes } = page();
  applyConfig(
    { snd_volmaster: "30", snd_volbattle_options: "50", snd_volgeneral: "20", snd_volui: "0" },
    { snd_volmaster: "60" },
    target,
  );
  assert.deepEqual(volumes, [
    ["master", 0.3],
    ["battle", 0.5],
    ["general", 0.2],
    ["interface", 0],
  ]);
});

test("a volume that did not change is not set again", () => {
  const { target, volumes } = page();
  applyConfig({ snd_volmaster: "60" }, { snd_volmaster: "60" }, target);
  assert.deepEqual(volumes, []);
});

test("a range widget switched off or on sets the page's toggle", () => {
  const { target, set } = page();
  applyConfig({ BarWebAttackRange: "0" }, { BarWebAttackRange: "1" }, target);
  assert.deepEqual(set, [["attackrange", false]]);
});

test("the sensor toggle is on while any of the sensor widgets is", () => {
  const { target, set } = page();
  const all = { BarWebRadarRange: "1", BarWebSonarRange: "1", BarWebLosRange: "1" };
  applyConfig({ ...all, BarWebRadarRange: "0" }, all, target);
  assert.deepEqual(set, []);
  applyConfig({ BarWebRadarRange: "0", BarWebSonarRange: "0", BarWebLosRange: "0" }, all, target);
  assert.deepEqual(set, [["sensorrange", false]]);
});

test("the icon scale and the distance slider set the renderer's icon rule", () => {
  const { target, viewer } = page();
  applyConfig({ UnitIconScaleUI: "1.5" }, { UnitIconScaleUI: "1.05" }, target);
  assert.deepEqual(viewer.iconRule, { scale: 1.5 });
  applyConfig({ UnitIconScaleUI: "0" }, { UnitIconScaleUI: "1.5" }, target);
  assert.deepEqual(viewer.iconRule, { scale: 0 });
  applyConfig({ UnitIconFadeStart: "2000", UnitIconFadeVanish: "2000" }, {}, target);
  assert.deepEqual(viewer.iconRule, { fadeStart: 2000, fadeVanish: 2000 });
});

test("an icon setting that did not change or means nothing is left alone", () => {
  const { target, viewer } = page();
  applyConfig(
    { UnitIconScaleUI: "1.5", UnitIconFadeStart: "0" },
    { UnitIconScaleUI: "1.5" },
    target,
  );
  assert.equal(viewer.iconRule, null);
});

test("the Graphics tab's preset picks the renderer's preset", () => {
  const { target, qualities } = page();
  for (const name of ["lowest", "low", "medium", "high", "ultra", "custom"]) {
    applyConfig({ graphicsPreset: name }, {}, target);
  }
  assert.deepEqual(qualities, ["low", "low", "medium", "high", "ultra"]);
});

test("a game starts with ultra where it was chosen, else with the page's own preset", () => {
  assert.equal(startQuality({ graphicsPreset: "ultra" }, "medium"), "ultra");
  assert.equal(startQuality({ graphicsPreset: "high" }, "medium"), "medium");
});

const dataOf = (entries) => `return { data = { ${entries} } }`;

test("the health bars' scale and height come from BAR's widget data", () => {
  const { target, viewer } = page();
  applyWidgetData(dataOf('["Health Bars GL4"] = { barHeight = 1.8, barScale = 1.5, }'), target);
  assert.deepEqual(viewer.bars, { scale: 1.5, height: 2 });
  applyWidgetData(dataOf("TeamPlatter = { opacity = 0.3, }"), target);
  assert.deepEqual(viewer.bars, { scale: 1.5, height: 2 }, "other widgets leave them");
});

test("the selection and fog opacities are factors of the widgets' defaults", () => {
  const { target, viewer } = page();
  applyWidgetData(
    dataOf('["Selected Units GL4"] = { opacity = 0.095, }, ["LOS colors"] = { opacity = 0.33, }'),
    target,
  );
  assert.ok(Math.abs(viewer.selectionAlpha - 0.45) < 1e-9);
  assert.ok(Math.abs(viewer.fogStrength - 0.5) < 1e-9);
  applyWidgetData(dataOf('["Selected Units GL4"] = { opacity = 0.5, }'), target);
  assert.equal(viewer.selectionAlpha, 1, "at most opaque");
});

test("the sensor rings' opacities are factors of each widget's default", () => {
  const { target, opacities } = page();
  applyWidgetData(
    dataOf(
      '["Sensor Ranges Radar"] = { opacity = 0.08, }, ["Sensor Ranges LOS"] = { opacity = 0.16, }',
    ),
    target,
  );
  assert.deepEqual(opacities, { radar: 0.5, los: 2 });
});

test("the metal spots' values follow BAR's switch only when it changes", () => {
  const { target, set } = page();
  const off = dataOf("Metalspots = { showValue = false, }");
  const on = dataOf("Metalspots = { showValue = true, }");
  applyWidgetData(off, target, on);
  assert.deepEqual(set, [["metalvalues", false]]);
  applyWidgetData(on, target, off);
  assert.deepEqual(set.at(-1), ["metalvalues", true]);
});

test("BAR's saved default never switches the metal values off", () => {
  const { target, set } = page();
  const off = dataOf("Metalspots = { showValue = false, }");
  applyWidgetData(off, target); // at load
  applyWidgetData(off, target, off); // another widget's change rewrote the file
  applyWidgetData(off, target, dataOf("Other = { a = 1, }")); // no Metalspots before: BAR's false
  assert.deepEqual(set, []);
});

test("a side's defence kinds are saved, and its toggle is on while one is", () => {
  const { target, kinds, set } = page();
  applyWidgetData(
    dataOf('["Defense Range GL4"] = { enabled = { ally = { air = true, ground = false } } }'),
    target,
  );
  assert.deepEqual(kinds, { "ally.air": true, "ally.ground": false });
  assert.deepEqual(set, [["allydefence", true]]);
  applyWidgetData(
    dataOf('["Defense Range GL4"] = { enabled = { enemy = { air = false, ground = false } } }'),
    target,
  );
  assert.deepEqual(set.at(-1), ["defencerange", false]);
});

test("the mouse and minimap settings reach the page", () => {
  const { target, input, folds } = page();
  applyConfig(
    { DoubleClickTime: "300", MouseDragSelectionThreshold: "12", MinimapMinimize: "1" },
    {},
    target,
  );
  assert.deepEqual(input, { doubleClickMs: 300, dragThreshold: 12 });
  assert.deepEqual(folds, [false]);
});

test("a range widget's stand-in is on or off as the page has it, and writes its key", () => {
  const range = RANGE_WIDGETS[0];
  const text = rangeWidgetText(range, false);
  assert.match(text, /name = "Attack Range GL4"/);
  assert.match(text, /enabled = false/);
  assert.match(text, /SetConfigInt\("BarWebAttackRange", 1\)/);
  assert.doesNotMatch(text, /Shutdown|, 0\)/, "a quit stops every widget: no off is written then");
  const files = rangeWidgetFiles({ BarWebAttackRange: "1" });
  assert.equal(files.length, RANGE_WIDGETS.length);
  assert.match(files[0].text, /enabled = true/);
});

// BAR's saved widget data with the widgets' order (0: switched off).
const orderOf = (entries) => `return { order = { ${entries} }, data = {} }`;

test("a range widget switched off or on in BAR's window turns the page's toggle", () => {
  const { target, set } = page();
  const on = orderOf(
    '["Attack Range GL4"] = 12, ["Sensor Ranges Radar"] = 13, ["Sensor Ranges LOS"] = 14,',
  );
  const attackOff = orderOf(
    '["Attack Range GL4"] = 0, ["Sensor Ranges Radar"] = 13, ["Sensor Ranges LOS"] = 14,',
  );
  applyWidgetData(attackOff, target, on);
  applyWidgetData(on, target, attackOff);
  assert.deepEqual(set, [
    ["attackrange", false],
    ["attackrange", true],
  ]);
});

test("the saved order at load and unchanged orders leave the toggles", () => {
  const { target, set } = page();
  const off = orderOf('["Attack Range GL4"] = 0,');
  applyWidgetData(off, target); // at load: the page's own toggles stand
  applyWidgetData(off, target, off);
  assert.deepEqual(set, []);
});

test("a sensor toggle stays on while one of its widgets is", () => {
  const { target, set } = page();
  const both = orderOf('["Sensor Ranges Radar"] = 13, ["Sensor Ranges LOS"] = 14,');
  const radarOff = orderOf('["Sensor Ranges Radar"] = 0, ["Sensor Ranges LOS"] = 14,');
  applyWidgetData(radarOff, target, both);
  assert.deepEqual(set, []);
});

test("the camera keys are factors of the engine's defaults", () => {
  assert.deepEqual(cameraSettingsOf({}), {
    zoomInToPointer: true,
    zoomOutFromPointer: false,
    minDistance: 0,
    moveSpeed: 1,
    zoomSpeed: 1,
    reverseZoom: false,
    invertMouse: false,
    edgeScroll: true,
    edgeWidth: 0.02,
  });
  const set = cameraSettingsOf({
    CamSpringScrollSpeed: "20",
    ScrollWheelSpeed: "50",
    InvertMouse: "1",
    EdgeMoveWidth: "0",
    CamSpringZoomInToMousePos: "0",
    CamSpringZoomOutFromMousePos: "1",
    CamSpringMinZoomDistance: "500",
  });
  assert.deepEqual(set, {
    zoomInToPointer: false,
    zoomOutFromPointer: true,
    minDistance: 500,
    moveSpeed: 2,
    zoomSpeed: 2,
    reverseZoom: true,
    invertMouse: true,
    edgeScroll: false,
    edgeWidth: 0,
  });
});

test("the window's camera options set the viewer's camera, once", () => {
  const { target, viewer } = page();
  applyConfig({ ScrollWheelSpeed: "-50" }, { ScrollWheelSpeed: "-25" }, target);
  assert.equal(viewer.cameraSettings.zoomSpeed, 2);
  viewer.cameraSettings = null;
  applyConfig({ ScrollWheelSpeed: "-50" }, { ScrollWheelSpeed: "-50" }, target);
  assert.equal(viewer.cameraSettings, null);
});
