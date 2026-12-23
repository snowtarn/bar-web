// The keyboard shortcuts: one table that binds the page's keys (interface.mjs wireKeys) and that
// the About list shows, with the renderer's camera keys (camera-input.ts CAMERA_KEYS), so the
// list cannot drift from what the keys do. inFields: also while typing in a field; once: a held
// key's repeats are dropped; recorded: only where the playback can go back (a recorded replay's
// transport `rewinds`); seconds: a step back or ahead.

function step(key, does, seconds) {
  return { id: "step", keys: [key], label: key.toUpperCase(), does, seconds, recorded: true };
}

export const SHORTCUTS = [
  { id: "play", keys: [" "], label: "Space", does: "Play or pause", once: true },
  { id: "mute", keys: ["m"], label: "M", does: "Sound on or off" },
  {
    id: "back",
    keys: ["escape"],
    label: "Esc",
    does: "Close a view, or undo the last choice",
    inFields: true,
  },
  { id: "keys", keys: ["?"], label: "?", does: "Show or hide this list" },
  { id: "fight", keys: ["n"], label: "N", does: "Next fight", recorded: true, once: true },
  step("j", "Back 5 seconds", -5),
  step("l", "Ahead 5 seconds", 5),
  step(",", "Back 1 second", -1),
  step(".", "Ahead 1 second", 1),
];

// The shortcuts a page has.
export function shortcutsFor({ recorded = false } = {}) {
  return SHORTCUTS.filter((s) => recorded || !s.recorded);
}

const CAMERA_ROWS = [
  ["Move the camera", ["panForward", "panLeft", "panBack", "panRight"]],
  ["Turn the camera", ["turnLeft", "turnRight"]],
  ["Tilt the camera", ["tiltUp", "tiltDown"]],
  ["Zoom in, out", ["zoomIn", "zoomOut"]],
];

function inField(target) {
  return Boolean(target?.closest?.("input, select, textarea"));
}

// None with Ctrl, Alt or Meta held: those are the browser's.
export function shortcutOf(e, shortcuts = shortcutsFor()) {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const key = e.key.toLowerCase();
  const shortcut = shortcuts.find((s) => s.keys.includes(key));
  if (!shortcut || (inField(e.target) && !shortcut.inFields)) return null;
  return shortcut;
}

const KEY_LABELS = {
  arrowup: "↑",
  arrowleft: "←",
  arrowdown: "↓",
  arrowright: "→",
  pageup: "PgUp",
  pagedown: "PgDn",
};

function keyLabel(key) {
  return KEY_LABELS[key] ?? key.toUpperCase();
}

// The moves' first keys, then their arrow keys if every move has one besides. A move with no
// key, as the play keymap has no turn, leaves the row out.
function rowKeys(cameraKeys, moves) {
  const keys = moves.map((m) => cameraKeys[m]);
  if (keys.some((k) => k.length === 0)) return [];
  const first = keys.map(([key]) => key);
  const arrows = keys.map((k) => k.find((key) => key.startsWith("arrow")));
  const groups = [first];
  if (arrows.every(Boolean) && arrows.some((key, i) => key !== first[i])) groups.push(arrows);
  return groups.map((group) => group.map(keyLabel));
}

// [{title, rows: [[keys, does]]}], keys as groups of keys: [["Q", "E"]]. No cameraKeys: no
// camera section.
export function shortcutSections(cameraKeys = null, shortcuts = shortcutsFor()) {
  const playback = { title: "Playback", rows: shortcuts.map((s) => [[[s.label]], s.does]) };
  if (!cameraKeys) return [playback];
  const rows = CAMERA_ROWS.map(([does, moves]) => [rowKeys(cameraKeys, moves), does]).filter(
    ([keys]) => keys.length > 0,
  );
  return [playback, { title: "Camera", rows }];
}
