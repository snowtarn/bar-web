// BAR's mouse settings DoubleClickTime and MouseDragSelectionThreshold, set by the settings window
// and read when a click is judged.

export const DEFAULT_DOUBLE_CLICK_MS = 200; // BAR's own default
const DEFAULT_DRAG_THRESHOLD = 4; // CSS pixels, the engine's default

export const inputSettings = {
  doubleClickMs: DEFAULT_DOUBLE_CLICK_MS,
  dragThreshold: DEFAULT_DRAG_THRESHOLD,
};

export function resetInputSettings() {
  inputSettings.doubleClickMs = DEFAULT_DOUBLE_CLICK_MS;
  inputSettings.dragThreshold = DEFAULT_DRAG_THRESHOLD;
}
