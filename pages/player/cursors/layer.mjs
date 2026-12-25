// The cursor layer: a 2D canvas over the renderer's, under the panels, drawing a CursorFrame
// (timeline.mjs) with the renderer's view-projection. Cheap by construction: names prerendered
// into sprites, only the area drawn last cleared, no layout read or allocation per frame, and
// the canvas hidden while empty.

import { Click } from "../data/track.mjs";
import {
  CLICK_COLOURS,
  DOT_RADIUS,
  inside,
  layerRatio,
  legibleColour,
  MINIMAP_RING,
  minimapPoint,
  nameAlpha,
  PULSE_FROM,
  PULSE_TO,
  project,
  RING_RADIUS,
} from "./look.mjs";

const MARGIN = 160; // CSS pixels beyond the view a cursor's name may still reach into it
const DOT_ALPHA = 0.85;

// BAR's cursor: a disc inside a ring, outlined dark so it shows on any ground.
function drawMark(c, x, y, colour) {
  c.strokeStyle = "rgba(0, 0, 0, 0.75)";
  c.lineWidth = 3.5;
  c.beginPath();
  c.arc(x, y, RING_RADIUS, 0, Math.PI * 2);
  c.stroke();
  c.strokeStyle = colour;
  c.lineWidth = 1.75;
  c.stroke();
  c.beginPath();
  c.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
  c.fillStyle = colour;
  c.fill();
  c.lineWidth = 1;
  c.strokeStyle = "rgba(0, 0, 0, 0.75)";
  c.stroke();
}

// Draw at (x - ax, y - ay), w × h CSS pixels; the mark is its first dotW columns.
function makeSprite(name, colour, ratio, fontPx) {
  const font = `600 ${fontPx}px system-ui, sans-serif`;
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = font;
  const textW = name ? Math.ceil(measure.measureText(name).width) : 0;
  const r = RING_RADIUS + 2;
  const w = r * 2 + (name ? 4 + textW + 2 : 0);
  const h = r * 2 + (name ? fontPx : 0);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * ratio);
  canvas.height = Math.ceil(h * ratio);
  const c = canvas.getContext("2d");
  c.scale(ratio, ratio);
  const dotY = h - r;
  drawMark(c, r, dotY, colour);
  if (name) {
    c.font = font;
    c.textBaseline = "alphabetic";
    c.lineWidth = 3;
    c.strokeStyle = "rgba(0, 0, 0, 0.7)";
    c.strokeText(name, r * 2 + 2, fontPx);
    c.fillStyle = legibleColour(colour);
    c.fillText(name, r * 2 + 2, fontPx);
  }
  return { canvas, ax: r, ay: dotY, w, h, dotW: r * 2 };
}

export class CursorLayer {
  // Goes right after the renderer's canvas, so the panels stay above.
  constructor(under, viewer) {
    this.viewer = viewer;
    this.under = under;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "cursor-layer";
    this.canvas.hidden = true;
    under.after(this.canvas);
    this.c = this.canvas.getContext("2d");
    this.point = new Float32Array(2);
    this.dirty = new Float32Array(4); // x0, y0, x1, y1 drawn last (CSS pixels)
    this.sprites = new Map(); // player -> {key, sprite}
    this.colours = new Map(); // player -> CSS colour
    this.minimap = null; // {rect, map} while the minimap is shown
    this.phone = false;
    this.resize();
  }

  resize(phone = this.phone) {
    this.phone = phone;
    this.ratio = layerRatio(globalThis.devicePixelRatio, phone);
    this.width = this.under.clientWidth;
    this.height = this.under.clientHeight;
    this.canvas.width = Math.round(this.width * this.ratio);
    this.canvas.height = Math.round(this.height * this.ratio);
    this.c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.sprites.clear();
    this.resetDirty();
  }

  setPlayer(player, name, colour, withName) {
    const key = `${withName ? name : ""}|${colour}`;
    const held = this.sprites.get(player);
    if (held?.key === key) return;
    const fontPx = this.phone ? 11 : 13;
    this.sprites.set(player, {
      key,
      sprite: makeSprite(withName ? name : "", colour, this.ratio, fontPx),
    });
    this.colours.set(player, colour);
  }

  setMinimap(minimap) {
    this.minimap = minimap;
  }

  hide() {
    this.clearDirty();
    this.canvas.hidden = true;
  }

  // Hidden while nothing is on it, so it costs no compositing then.
  draw(frame) {
    this.clearDirty();
    const names = nameAlpha(this.viewer.camera.distance);
    for (let i = 0; i < frame.count; i++) this.drawCursor(frame, i, names);
    for (let i = 0; i < frame.pulses; i++) this.drawPulse(frame, i);
    if (this.minimap) for (let i = 0; i < frame.count; i++) this.drawMinimapDot(frame, i);
    this.c.globalAlpha = 1;
    const empty = this.dirty[2] < this.dirty[0];
    if (this.canvas.hidden !== empty) this.canvas.hidden = empty;
  }

  drawCursor(frame, i, names) {
    const held = this.sprites.get(frame.players[i]);
    if (!held || !this.onScreen(frame.xs[i], frame.zs[i])) return;
    const s = held.sprite;
    const x = this.point[0] - s.ax;
    const y = this.point[1] - s.ay;
    const alpha = frame.alphas[i] * DOT_ALPHA;
    this.c.globalAlpha = alpha;
    this.drawPart(s, 0, s.dotW, x, y);
    if (s.w > s.dotW && names > 0.05) {
      this.c.globalAlpha = alpha * names;
      this.drawPart(s, s.dotW, s.w - s.dotW, x, y);
    }
    this.grow(x, y, x + s.w, y + s.h);
  }

  drawPart(s, from, w, x, y) {
    const r = this.ratio;
    this.c.drawImage(s.canvas, from * r, 0, w * r, s.h * r, x + from, y, w, s.h);
  }

  drawPulse(frame, i) {
    if (!this.onScreen(frame.pulseXs[i], frame.pulseZs[i])) return;
    const age = frame.pulseAges[i];
    const r = PULSE_FROM + (PULSE_TO - PULSE_FROM) * age;
    const x = this.point[0];
    const y = this.point[1];
    const c = this.c;
    c.globalAlpha = 1 - age;
    c.strokeStyle = CLICK_COLOURS[frame.pulseKinds[i]] ?? CLICK_COLOURS[Click.Other];
    c.lineWidth = frame.pulseKinds[i] === Click.Mark ? 3 : 2;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.stroke();
    this.grow(x - r - 2, y - r - 2, x + r + 2, y + r + 2);
  }

  // A ring, as unit dots on the minimap are filled squares.
  drawMinimapDot(frame, i) {
    const colour = this.colours.get(frame.players[i]);
    if (!colour) return;
    minimapPoint(this.minimap.rect, this.minimap.map, frame.xs[i], frame.zs[i], this.point);
    const x = this.point[0];
    const y = this.point[1];
    const c = this.c;
    c.globalAlpha = frame.alphas[i];
    c.beginPath();
    c.arc(x, y, MINIMAP_RING, 0, Math.PI * 2);
    c.lineWidth = 3;
    c.strokeStyle = "rgba(0, 0, 0, 0.8)";
    c.stroke();
    c.lineWidth = 1.5;
    c.strokeStyle = colour;
    c.stroke();
    this.grow(
      x - MINIMAP_RING - 2,
      y - MINIMAP_RING - 2,
      x + MINIMAP_RING + 2,
      y + MINIMAP_RING + 2,
    );
  }

  // Into this.point; false when not to be drawn.
  onScreen(x, z) {
    const y = this.viewer.surfaceHeight(x, z);
    const m = this.viewer.viewProjection;
    if (!project(m, x, y, z, this.width, this.height, MARGIN, this.point)) return false;
    return !inside(this.minimap?.rect ?? null, this.point[0], this.point[1]);
  }

  grow(x0, y0, x1, y1) {
    const d = this.dirty;
    d[0] = Math.min(d[0], x0);
    d[1] = Math.min(d[1], y0);
    d[2] = Math.max(d[2], x1);
    d[3] = Math.max(d[3], y1);
  }

  resetDirty() {
    this.dirty.set([Infinity, Infinity, -Infinity, -Infinity]);
  }

  clearDirty() {
    const d = this.dirty;
    if (d[2] >= d[0]) this.c.clearRect(d[0] - 2, d[1] - 2, d[2] - d[0] + 4, d[3] - d[1] + 4);
    d[0] = Infinity;
    d[1] = Infinity;
    d[2] = -Infinity;
    d[3] = -Infinity;
  }
}
