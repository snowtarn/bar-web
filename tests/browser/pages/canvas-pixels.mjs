// The canvas in the screen's own pixels (pixels=3200x1800), whatever the browser's zoom: a zoomed
// page has another pixel ratio, and the same size in CSS pixels then draws fewer or more of them.

// The canvas's CSS size, [width, height]; null when the address does not ask.
export function canvasCssSize(params, pixelRatio) {
  const asked = params.get("pixels");
  if (asked === null) return null;
  const size = /^(\d+)x(\d+)$/.exec(asked);
  if (!size) throw new Error(`pixels: ${asked} is not WIDTHxHEIGHT`);
  return [size[1] / pixelRatio, size[2] / pixelRatio];
}

export function sizeCanvas(canvas, params, pixelRatio = devicePixelRatio) {
  const size = canvasCssSize(params, pixelRatio);
  if (size) [canvas.style.width, canvas.style.height] = size.map((side) => `${side}px`);
}
