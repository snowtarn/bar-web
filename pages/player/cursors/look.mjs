// How the cursor layer looks and where its marks go, after BAR's ally cursors
// (BAR gui_ally_cursors.lua). Pure helpers, allocation-free where they run every frame.

import { Click } from "../data/track.mjs";

const NAME_FADE_FROM = 4000; // camera distance, elmos
const NAME_FADE_TO = 6500;
export const RING_RADIUS = 6; // CSS pixels
export const DOT_RADIUS = 2.5;
export const PULSE_FROM = 5;
export const PULSE_TO = 22;
export const MINIMAP_RING = 4;

// (BAR gui_commands_fx.lua, renderer command-kinds.ts)
export const CLICK_COLOURS = [];
CLICK_COLOURS[Click.Other] = "rgb(230, 230, 230)";
CLICK_COLOURS[Click.Move] = "rgb(128, 255, 128)";
CLICK_COLOURS[Click.Fight] = "rgb(255, 51, 255)";
CLICK_COLOURS[Click.Patrol] = "rgb(51, 128, 255)";
CLICK_COLOURS[Click.Attack] = "rgb(255, 51, 51)";
CLICK_COLOURS[Click.Build] = "rgb(0, 255, 0)";
CLICK_COLOURS[Click.Repair] = "rgb(255, 230, 51)";
CLICK_COLOURS[Click.Reclaim] = "rgb(128, 255, 102)";
CLICK_COLOURS[Click.Mark] = "rgb(255, 255, 255)";

const NAME_MIN_LUMINANCE = 0.45;

// Dark team colours lightened for a name's text to read on dark outlines.
export function legibleColour(colour) {
  const [r, g, b] = (colour.match(/\d+/g) ?? ["255", "255", "255"]).map(Number);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (luminance >= NAME_MIN_LUMINANCE) return colour;
  const t = (NAME_MIN_LUMINANCE - luminance) / (1 - luminance);
  const mix = (v) => Math.round(v + (255 - v) * t);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export function nameAlpha(distance) {
  if (distance <= NAME_FADE_FROM) return 1;
  return Math.max(0, 1 - (distance - NAME_FADE_FROM) / (NAME_FADE_TO - NAME_FADE_FROM));
}

// Column-major view-projection, depth 0..1. False when behind the camera or beyond `margin`.
export function project(m, x, y, z, width, height, margin, out) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 1e-6) return false;
  const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  out[0] = (nx * 0.5 + 0.5) * width;
  out[1] = (0.5 - ny * 0.5) * height;
  return (
    out[0] > -margin && out[0] < width + margin && out[1] > -margin && out[1] < height + margin
  );
}

export function minimapPoint(rect, map, x, z, out) {
  out[0] = rect.x + (Math.min(map.width, Math.max(0, x)) / map.width) * rect.width;
  out[1] = rect.y + (Math.min(map.height, Math.max(0, z)) / map.height) * rect.height;
}

// The world's cursors are not drawn over the minimap.
export function inside(rect, x, y) {
  return (
    rect !== null &&
    x >= rect.x &&
    x < rect.x + rect.width &&
    y >= rect.y &&
    y < rect.y + rect.height
  );
}

// Capped as the renderer caps its render scale.
export function layerRatio(devicePixelRatio, phone) {
  return Math.min(devicePixelRatio || 1, phone ? 1.5 : 2);
}

// As BAR: a view shows its allies' cursors, full view (-1) everyone's, never a spectator's.
export function shownPlayers(players, teams, view, out = new Uint8Array(256)) {
  out.fill(0);
  const allyOf = new Map(teams.map((t) => [t.id, t.allyTeam]));
  for (const p of players) {
    if (p.spectator || !allyOf.has(p.team)) continue;
    if (view < 0 || allyOf.get(p.team) === view) out[p.id] = 1;
  }
  return out;
}
