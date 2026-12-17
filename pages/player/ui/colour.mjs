// A team colour (r, g, b in 0..1) for CSS.
export function cssColour([r, g, b], alpha) {
  const byte = (x) => Math.round(x * 255);
  const rgb = `${byte(r)}, ${byte(g)}, ${byte(b)}`;
  return alpha === undefined ? `rgb(${rgb})` : `rgba(${rgb}, ${alpha})`;
}
