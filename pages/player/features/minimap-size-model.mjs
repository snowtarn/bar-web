// The minimap's size as BAR works it out (BAR gui_minimap.lua), so it matches the native game.

const DEFAULT_MAX_HEIGHT = 0.32; // BAR's config MinimapMaxHeight, a fraction of the window's height
const MAX_WIDTH = 0.25; // of the window's width, when no top bar tells where the room ends
const MARGINS_KEPT = 6; // element margins left between the minimap and the top bar

// BAR's FlowUI element margin for a window of height `vsy` (UI scale 1).
const elementMargin = (vsy) => Math.floor(0.0045 * vsy);

function widthLimit({ width, height }, topbarLeft) {
  if (topbarLeft === null) return MAX_WIDTH;
  return (topbarLeft - MARGINS_KEPT * elementMargin(height)) / width;
}

// `map` in elmos, the result in CSS pixels; `topbarLeft` null when there is no top bar.
export function barMinimapSize({ view, map, maxHeight = DEFAULT_MAX_HEIGHT, topbarLeft = null }) {
  const ratio = map.width / map.height;
  const limit = widthLimit(view, topbarLeft) * (view.width / view.height);
  const widest = Math.min(maxHeight * ratio, limit);
  const tallest = widest >= limit ? widest / ratio : maxHeight;
  return {
    width: Math.floor(widest * view.height),
    height: Math.floor(tallest * view.height),
  };
}

export function leftOfPanel(pictures, panel) {
  const lefts = pictures.filter((p) => p.panel === panel).map((p) => p.rect[0]);
  return lefts.length === 0 ? null : Math.min(...lefts);
}

// BAR's minimap_maxheight option.
export function minimapSettings() {
  const state = { maxHeight: DEFAULT_MAX_HEIGHT };
  return {
    get maxHeight() {
      return state.maxHeight;
    },
    set(value) {
      if (Number.isFinite(value) && value > 0) state.maxHeight = value;
    },
  };
}
