// Reclaim fields as BAR shows them (BAR gui_reclaim_field_highlight.lua), from the fields LuaUI
// gathers (skirmish/widgets/luaui-reclaim.mjs). Pure functions.

// BAR's alwaysShowFieldsThreshold: smaller fields show while a reclaimer is selected.
export const ALWAYS_SHOWN = 500;

// Fraction of the way out from the middle. Energy alphas are BAR's times its multiplier 0.44.
export const GRADIENT_START = 0.75;

export const KINDS = Object.freeze({
  metal: {
    fill: [0, 0, 0, 0.055], // the widget's fillAlpha, and
    edgeAlpha: 0.13, // its gradientAlpha at the edge
    edge: [255, 255, 255, 0.35],
    text: [230, 230, 230, 1],
    textScale: 1,
  },
  energy: {
    fill: [204, 204, 0, 0.024],
    edgeAlpha: 0.057,
    edge: [255, 230, 0, 0.3],
    text: [255, 230, 25, 1],
    textScale: 0.5,
  },
});

export function shownFields(fields, { builderSelected, forced }) {
  if (builderSelected || forced) return fields;
  return fields.filter((field) => field.value >= ALWAYS_SHOWN);
}

// As BAR's FormatResourceText: 950, 1.2K, 27.2K, 1.5M.
export function fieldText(value) {
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return String(Math.round(value));
}

const MIN_PIXELS = 11;
const MAX_PIXELS = 34;

// Grows with the field on screen, as BAR's with its area (fontSizeMin to fontSizeMax), clamped.
export function textPixels(widthPixels, scale = 1) {
  const size = Math.min(MAX_PIXELS, Math.max(MIN_PIXELS, widthPixels * 0.22));
  return Math.round(size * scale);
}

export function boxOf(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// Chaikin's corner cutting, as BAR smooths its outlines (smoothingSegments).
export function smoothed(points, rounds = 2) {
  let ring = points;
  for (let r = 0; r < rounds && ring.length > 2; r++) {
    ring = ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length];
      return [
        [0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]],
        [0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]],
      ];
    });
  }
  return ring;
}
