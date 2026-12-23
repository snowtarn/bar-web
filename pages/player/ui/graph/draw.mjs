// Draws the graph over the playback bar (metrics.mjs): without spoilers all teams together as a
// filled area, with spoilers one line per ally team over a faint area of the sum.

import { graphLines } from "./metrics.mjs";

const COLUMN_PX = 2; // CSS pixels per column

function sizeCanvas(canvas) {
  const dpr = globalThis.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

// The scale's lines: the graph's top and half of it, which the scale beside it names (panel.mjs).
function scaleLines(ctx, w, h, dpr) {
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  for (const y of [0, Math.round(h / 2)]) ctx.fillRect(0, y, w, dpr);
}

// NaN: not simulated yet.
function area(ctx, heights, w, h) {
  const step = w / heights.length;
  ctx.beginPath();
  ctx.moveTo(0, h);
  heights.forEach((v, i) => {
    const y = h - (Number.isFinite(v) ? v : 0) * h;
    ctx.lineTo(i * step, y);
    ctx.lineTo((i + 1) * step, y);
  });
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function line(ctx, heights, w, h) {
  const step = w / heights.length;
  ctx.beginPath();
  let drawing = false;
  heights.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    const y = h - 1 - v * (h - 2);
    if (drawing) ctx.lineTo((i + 0.5) * step, y);
    else ctx.moveTo((i + 0.5) * step, y);
    drawing = true;
  });
  ctx.stroke();
}

export function drawGraph(canvas, stats, { metric, spoilers, allyColour }) {
  const { w, h, dpr } = sizeCanvas(canvas);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  if (!stats) return null;
  scaleLines(ctx, w, h, dpr);
  const columns = Math.max(8, Math.round(w / dpr / COLUMN_PX));
  const total = graphLines(stats, metric, columns, { spoilers: false });
  ctx.fillStyle = spoilers ? "rgba(255, 255, 255, 0.12)" : "rgba(255, 255, 255, 0.35)";
  for (const l of total.lines) area(ctx, l.heights, w, h);
  if (!spoilers) {
    // the area's top edge, brighter: its shape reads over a light map too
    ctx.lineWidth = dpr;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
    for (const l of total.lines) line(ctx, l.heights, w, h);
    return total;
  }
  const each = graphLines(stats, metric, columns, { spoilers: true });
  ctx.lineWidth = 1.5 * dpr;
  for (const l of each.lines) {
    ctx.strokeStyle = allyColour(l.allyTeam);
    line(ctx, l.heights, w, h);
  }
  return each;
}
