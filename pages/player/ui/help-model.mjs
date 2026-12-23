// The interface's short help, shown once on a first visit (help-view.mjs) and again from the gear
// menu. helpMode: "asked" (help=1), "first", or "menu" only: help=0, a browser a test tool
// drives, or a measured run.

const SEEN_KEY = "bar-help-seen.v1";

const TOUCH = [
  ["Move", "drag with one finger"],
  ["Zoom and turn", "pinch with two fingers"],
  ["Select a unit", "tap it"],
  ["Select several", "double tap and drag, or hold a finger and drag"],
];

const MOUSE = [
  ["Move", "drag with the middle button, or W A S D"],
  ["Zoom", "the wheel"],
  ["Turn", "drag with the right button"],
  ["Select", "click a unit, or drag a box"],
];

// A recorded replay steps by keys (shortcuts.mjs), which a touch screen has none of.
const STEPS = [
  ["Step", "J and L by 5 seconds, comma and period by 1"],
  ["Next fight", "N, or the button beside play"],
];
const KEYS = ["All keys", "?"];

const VIEWS = (touch, steps) => [
  ["Time", `${touch ? "tap" : "click"} or drag along the bar at the bottom`],
  touch ? ["Show the bar", "tap the picture"] : ["Pause", "Space"],
  ...(steps && !touch ? STEPS : []),
  ["Chat", "the speech button in the bar"],
  ["Minimap", `top left: ${touch ? "tap" : "click"} to move there`],
  ["Options", "the gear: playback settings"],
  ...(touch ? [] : [KEYS]),
];

export function helpLines({ touch, steps = false }) {
  return [...(touch ? TOUCH : MOUSE), ...VIEWS(touch, steps)];
}

const measured = (params) =>
  params.get("sync") === "1" ||
  params.has("check") ||
  params.has("measure") ||
  params.get("stop") === "measured";

export function helpMode(params, { automated = false } = {}) {
  const asked = params.get("help");
  if (asked === "1") return "asked";
  return asked !== "0" && !automated && !measured(params) ? "first" : "menu";
}

export function helpSeen(storage) {
  try {
    return !storage || storage.getItem(SEEN_KEY) === "1";
  } catch {
    return true; // storage refused: never shown unasked, rather than every visit
  }
}

export function rememberHelpSeen(storage) {
  try {
    storage?.setItem(SEEN_KEY, "1");
  } catch {
    // storage refused: nothing to keep
  }
}
