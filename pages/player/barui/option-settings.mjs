// Applies BAR's settings window (gui_options.lua) to what the page draws and plays: config keys
// and saved widget data. The mapping is listed in docs/snapshot.md, "UI channel".
// Range widgets draw in 3D, so stand-ins of the same name carry their switches.

import { DEFAULT_SELECTION_ALPHA } from "../../../renderer/ts/scene/dist/index.js";
import { SENSOR_KINDS, sharedRangeSettings } from "../features/range-settings.mjs";
import { loadSettings } from "../sound/sound-settings.mjs";
import { OVERLAY_KEY, overlayStart } from "./overlay-setting.mjs";
import { RESET_KEY } from "./reset-settings.mjs";
import { widgetFields, widgetOrder } from "./widget-data.mjs";

// "custom" is absent, so it keeps what is drawn.
export const QUALITY_OF_PRESET = Object.freeze({
  lowest: "low",
  low: "low",
  medium: "medium",
  high: "high",
  ultra: "ultra",
});

// What the settings window starts from: the values the page draws and plays with. `version` tells
// BAR's start-up that its one-time defaults are set. Without it, it writes them over the kept
// settings before every game. Ref: BAR luaintro/springconfig.lua
export const BAR_DEFAULTS = Object.freeze({
  version: "1000", // above any of BAR's
  CamMode: "3",
  CamSpringMinZoomDistance: "0",
  EdgeMoveWidth: "0.02",
  UnitIconScaleUI: "1.15",
  UnitIconFadeStart: "3300",
  UnitIconFadeVanish: "3300",
});

// The renderer's bar height 1 is BAR's 0.9.
const BARS_WIDGET = "Health Bars GL4";
const BAR_HEIGHT_DEFAULT = 0.9;

// The widgets' default opacities, factor 1 in the page.
const SELECTION_WIDGET = "Selected Units GL4";
const SELECTION_OPACITY_DEFAULT = 0.19;
const FOG_WIDGET = "LOS colors";
const FOG_OPACITY_DEFAULT = 0.66;
const FOG_STRENGTH_MOST = 1.5;
const SENSOR_WIDGETS = Object.freeze({
  radar: { widget: "Sensor Ranges Radar", opacity: 0.16 },
  sonar: { widget: "Sensor Ranges Sonar", opacity: 0.17 },
  jammer: { widget: "Sensor Ranges Jammer", opacity: 0.08 },
  los: { widget: "Sensor Ranges LOS", opacity: 0.08 },
});
const DEFENCE_WIDGET = "Defense Range GL4";
const SIDES = ["ally", "enemy"];
const AGAINST = ["air", "ground"];

// A shared toggle is on while any of its widgets is.
export const RANGE_WIDGETS = Object.freeze([
  { widget: "Attack Range GL4", key: "BarWebAttackRange", toggle: "attackrange" },
  { widget: "Defense Range GL4", key: "BarWebDefenceRange", toggle: "defencerange" },
  { widget: "Sensor Ranges Radar", key: "BarWebRadarRange", toggle: "sensorrange" },
  { widget: "Sensor Ranges Sonar", key: "BarWebSonarRange", toggle: "sensorrange" },
  { widget: "Sensor Ranges LOS", key: "BarWebLosRange", toggle: "sensorrange" },
]);

// Engine defaults, the settings are factors of these. Negative wheel zooms in on wheel up.
const CAMERA_DEFAULTS = Object.freeze({ moveSpeed: 10, wheel: -25, edgeWidth: 0.02 });
const CAMERA_KEYS = [
  "CamSpringScrollSpeed",
  "ScrollWheelSpeed",
  "InvertMouse",
  "EdgeMoveWidth",
  "CamSpringZoomInToMousePos",
  "CamSpringZoomOutFromMousePos",
  "CamSpringMinZoomDistance",
];

export const VOLUMES = Object.freeze([
  { key: "snd_volmaster", volume: "master" },
  { key: "snd_volbattle_options", volume: "battle" },
  { key: "snd_volgeneral", volume: "general" },
  { key: "snd_volui", volume: "interface" },
  { key: "snd_volmusic", volume: "music" }, // lua/music.lua
]);

const percent = (fraction) => String(Math.round(fraction * 100));
const fraction = (text) => Math.min(1, Math.max(0, Number(text) / 100));
const isOn = (value) => value === "1";

// Stored by the page itself, so not kept as BAR's config.
export const MAPPED_KEYS = new Set([
  ...VOLUMES.map((v) => v.key),
  ...RANGE_WIDGETS.map((r) => r.key),
  OVERLAY_KEY,
  RESET_KEY,
]);

export function seedConfig({
  sound = loadSettings(),
  ranges = sharedRangeSettings(),
  overlay = overlayStart(new URLSearchParams(globalThis.location?.search)),
} = {}) {
  const config = { [OVERLAY_KEY]: overlay ? "1" : "0" };
  for (const { key, volume } of VOLUMES) config[key] = percent(sound[volume]);
  for (const { key, toggle } of RANGE_WIDGETS) config[key] = ranges.isOn(toggle) ? "1" : "0";
  return config;
}

const changed = (config, previous, key) => key in config && config[key] !== previous[key];

function applyVolumes(config, previous, sound) {
  for (const { key, volume } of VOLUMES) {
    if (changed(config, previous, key)) sound.setVolume(volume, fraction(config[key]));
  }
}

function applyRanges(config, previous, ranges) {
  const toggles = new Set(RANGE_WIDGETS.map((r) => r.toggle));
  for (const toggle of toggles) {
    const own = RANGE_WIDGETS.filter((r) => r.toggle === toggle);
    if (!own.some((r) => changed(config, previous, r.key))) continue;
    const on = own.some((r) => isOn(config[r.key] ?? previous[r.key]));
    if (ranges.isOn(toggle) !== on) ranges.set(toggle, on);
  }
}

const numberOf = (text) => {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
};

function applyOverlay(config, previous, frameInfo) {
  if (changed(config, previous, OVERLAY_KEY)) frameInfo?.set(isOn(config[OVERLAY_KEY]));
}

function applyIcons(config, previous, viewer) {
  const rule = {};
  const keys = {
    scale: "UnitIconScaleUI",
    fadeStart: "UnitIconFadeStart",
    fadeVanish: "UnitIconFadeVanish",
  };
  for (const [field, key] of Object.entries(keys)) {
    const value = changed(config, previous, key) ? numberOf(config[key]) : null;
    if (value !== null) rule[field] = value;
  }
  // 0 is the menu's "Off" (ui/icon-size.mjs)
  if (changed(config, previous, keys.scale) && config[keys.scale] === "0") rule.scale = 0;
  if (Object.keys(rule).length > 0) viewer.iconRule = rule;
}

// A fraction of the window's height.
function applyMinimap(config, previous, minimap) {
  const value = changed(config, previous, "MinimapMaxHeight")
    ? numberOf(config.MinimapMaxHeight)
    : null;
  if (value !== null) minimap.set(value);
}

const numberOr = (text, fallback) => {
  const value = Number(text);
  return text === undefined || !Number.isFinite(value) ? fallback : value;
};

export function cameraSettingsOf(config) {
  const wheel = numberOr(config.ScrollWheelSpeed, CAMERA_DEFAULTS.wheel);
  const edgeWidth = numberOr(config.EdgeMoveWidth, CAMERA_DEFAULTS.edgeWidth);
  return {
    zoomInToPointer: numberOr(config.CamSpringZoomInToMousePos, 1) !== 0,
    zoomOutFromPointer: numberOr(config.CamSpringZoomOutFromMousePos, 0) !== 0,
    minDistance: Math.max(0, numberOr(config.CamSpringMinZoomDistance, 0)),
    moveSpeed:
      numberOr(config.CamSpringScrollSpeed, CAMERA_DEFAULTS.moveSpeed) / CAMERA_DEFAULTS.moveSpeed,
    zoomSpeed: Math.abs(wheel) / Math.abs(CAMERA_DEFAULTS.wheel),
    reverseZoom: wheel > 0,
    invertMouse: isOn(config.InvertMouse),
    edgeScroll: edgeWidth > 0,
    edgeWidth,
  };
}

function applyCamera(config, previous, viewer) {
  if (CAMERA_KEYS.some((key) => changed(config, previous, key)))
    viewer.cameraSettings = cameraSettingsOf(config);
}

function applyInput(config, previous, input) {
  const time = changed(config, previous, "DoubleClickTime")
    ? numberOf(config.DoubleClickTime)
    : null;
  const drag = changed(config, previous, "MouseDragSelectionThreshold")
    ? numberOf(config.MouseDragSelectionThreshold)
    : null;
  if (time !== null) input.doubleClickMs = time;
  if (drag !== null) input.dragThreshold = drag;
}

function applyMinimize(config, previous, minimap) {
  if (changed(config, previous, "MinimapMinimize")) minimap?.show(!isOn(config.MinimapMinimize));
}

/**
 * The preset a game is first drawn with, before BAR's settings are applied: `normal`, but ultra
 * from the start, since the samples of a pixel stay what they are when the page starts.
 */
export const startQuality = ({ graphicsPreset }, normal) =>
  QUALITY_OF_PRESET[graphicsPreset] === "ultra" ? "ultra" : normal;

function applyQuality(config, previous, quality) {
  const name = QUALITY_OF_PRESET[config.graphicsPreset];
  if (changed(config, previous, "graphicsPreset") && name) quality(name);
}

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

function applyBars(text, viewer) {
  const { barScale, barHeight } = widgetFields(text, BARS_WIDGET);
  if (barScale === undefined && barHeight === undefined) return;
  const { scale, height } = viewer.bars;
  viewer.bars = {
    scale: barScale ?? scale,
    height: barHeight === undefined ? height : barHeight / BAR_HEIGHT_DEFAULT,
  };
}

function applyOpacities(text, viewer) {
  const selection = widgetFields(text, SELECTION_WIDGET).opacity;
  if (isNumber(selection))
    viewer.selectionAlpha = clamp(
      (DEFAULT_SELECTION_ALPHA * selection) / SELECTION_OPACITY_DEFAULT,
      0,
      1,
    );
  const fog = widgetFields(text, FOG_WIDGET).opacity;
  if (isNumber(fog)) viewer.fogStrength = clamp(fog / FOG_OPACITY_DEFAULT, 0, FOG_STRENGTH_MOST);
}

function applySensorOpacities(text, ranges) {
  for (const kind of SENSOR_KINDS) {
    const { widget, opacity } = SENSOR_WIDGETS[kind];
    const value = widgetFields(text, widget).opacity;
    if (isNumber(value)) ranges.setOpacity(kind, value / opacity);
  }
}

// A side's toggle is on while any of its kinds is.
function applyDefenceKinds(text, ranges) {
  const enabled = widgetFields(text, DEFENCE_WIDGET).enabled ?? {};
  for (const side of SIDES) {
    const kinds = enabled[side];
    if (typeof kinds !== "object") continue;
    for (const kind of AGAINST)
      if (typeof kinds[kind] === "boolean") ranges.setDefenceKind(side, kind, kinds[kind]);
    const on = AGAINST.some((kind) => ranges.defenceKind(side, kind));
    ranges.set(side === "ally" ? "allydefence" : "defencerange", on);
  }
}

// Order 0 means switched off. At load, with no `previous`, the page's toggles stand.
function applyRangeOrder(text, ranges, previous) {
  if (previous === null) return;
  const order = widgetOrder(text);
  const before = widgetOrder(previous);
  for (const toggle of new Set(RANGE_WIDGETS.map((r) => r.toggle))) {
    const own = RANGE_WIDGETS.filter((r) => r.toggle === toggle && r.widget in order);
    if (!own.some((r) => order[r.widget] !== before[r.widget])) continue;
    const on = own.some((r) => order[r.widget] > 0);
    if (ranges.isOn(toggle) !== on) ranges.set(toggle, on);
  }
}

// Only on a user change: BAR's saved default false must never turn the page's default on off.
function applyMetalValues(text, ranges, previous) {
  if (previous === null) return;
  const showValue = widgetFields(text, "Metalspots").showValue;
  const before = widgetFields(previous, "Metalspots").showValue ?? false;
  if (typeof showValue === "boolean" && showValue !== before) ranges.set("metalvalues", showValue);
}

// `previous` is null at load.
export function applyWidgetData(text, { viewer, ranges }, previous = null) {
  applyBars(text, viewer);
  applyOpacities(text, viewer);
  applySensorOpacities(text, ranges);
  applyDefenceKinds(text, ranges);
  applyMetalValues(text, ranges, previous);
  applyRangeOrder(text, ranges, previous);
}

export function applyConfig(config, previous, target) {
  applyVolumes(config, previous, target.sound);
  applyRanges(config, previous, target.ranges);
  applyOverlay(config, previous, target.frameInfo);
  applyIcons(config, previous, target.viewer);
  applyMinimap(config, previous, target.minimap);
  applyMinimize(config, previous, target.minimapPanel);
  applyInput(config, previous, target.input);
  applyCamera(config, previous, target.viewer);
  applyQuality(config, previous, target.quality);
  if (changed(config, previous, RESET_KEY)) target.reset?.(); // last, so the reset wins
}

const widgetFile = (key) => `web_${key.replace("BarWeb", "").toLowerCase()}.lua`;

export const rangeWidgetFile = ({ key }) => widgetFile(key);
export const rangeWidgetPath = (range) => `LuaUI/Widgets/${rangeWidgetFile(range)}`;

// Writes nothing on Shutdown: LuaUI stops every widget on quit too. Off comes from the saved order.
export function rangeWidgetText({ widget, key }, on) {
  return `function widget:GetInfo()
  return {
    name = ${JSON.stringify(widget)},
    desc = "The page's range display, as BAR's settings window switches it",
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = 0,
    enabled = ${on},
  }
end

function widget:Initialize()
  Spring.SetConfigInt(${JSON.stringify(key)}, 1)
end
`;
}

export function rangeWidgetFiles(config) {
  return RANGE_WIDGETS.map((range) => ({
    path: rangeWidgetPath(range),
    text: rangeWidgetText(range, isOn(config[range.key])),
  }));
}
