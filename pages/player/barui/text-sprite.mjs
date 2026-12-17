// Renders a draw-list text op to ImageData, `scale` device pixels per view pixel.
// One shared, only-growing canvas: a canvas per text made Safari leak gigabytes (docs/safari.md).
// Sprite offsets are in view pixels from the baseline start.

import { textRuns } from "./draw-list.mjs";

// Fractions of the font size.
const ASCENT = 1.1;
const DESCENT = 0.45;
const OUTLINE_PART = 0.09; // outline half width, BAR's look

const css = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha / 255})`;

export function spriteKey(op, family, scale) {
  return [family, op.size, op.flags, op.colour, op.outline, scale, ...op.bytes].join(",");
}

function measure(ctx, runs) {
  return runs.reduce((width, run) => width + ctx.measureText(run.text).width, 0);
}

function drawRuns(ctx, runs, x, y, paint) {
  for (const run of runs) {
    paint(run, x, y);
    x += ctx.measureText(run.text).width;
  }
}

export const createTextCanvas = () => new OffscreenCanvas(1, 1);

function contextOf(canvas, w, h) {
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  return canvas.getContext("2d", { willReadFrequently: true });
}

export function textSprite(op, family, scale, canvas) {
  const px = op.size * scale;
  const pad = Math.ceil(px * OUTLINE_PART * 2 + 2);
  const runs = textRuns(op.bytes);
  const font = `${px}px "${family}"`;
  let ctx = contextOf(canvas, 1, 1);
  ctx.font = font;
  const width = Math.max(1, Math.ceil(measure(ctx, runs)) + 2 * pad);
  const height = Math.max(1, Math.ceil(px * (ASCENT + DESCENT)) + 2 * pad);
  ctx = contextOf(canvas, width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.font = font;
  const baseline = pad + px * ASCENT;
  if (op.flags & 2) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    drawRuns(ctx, runs, pad + px * 0.06, baseline + px * 0.06, (r, x, y) =>
      ctx.fillText(r.text, x, y),
    );
  }
  if (op.flags & 1) {
    ctx.lineJoin = "round";
    ctx.lineWidth = px * OUTLINE_PART * 2;
    ctx.strokeStyle = css(op.outline, op.outline[3]);
    drawRuns(ctx, runs, pad, baseline, (r, x, y) => ctx.strokeText(r.text, x, y));
  }
  drawRuns(ctx, runs, pad, baseline, (run, x, y) => {
    ctx.fillStyle = css(run.colour ?? op.colour, op.colour[3]);
    ctx.fillText(run.text, x, y);
  });
  return {
    image: ctx.getImageData(0, 0, width, height),
    left: -pad / scale,
    top: baseline / scale,
    width: width / scale,
    height: height / scale,
  };
}
