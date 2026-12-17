// Bars above units, as BAR's gui_healthbars_gl4 has them: a dark frame and a fill, facing the
// screen, on top of everything. A health bar fills red to yellow to green; a build bar (below
// it, white) has the percentage built as digits to its left (a 3 x 5 pixel font), when the bar
// is wide enough. 30 vertices per bar (frame, fill, three glyph quads); the glyphs are
// degenerate on a health bar. Width from the unit's size on screen.
#include "include/frame.wgsl"

@group(0) @binding(1) var<storage, read> bars: array<vec4f>; // x y z value, width team row build

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec3f,
  @location(1) @interpolate(flat) team: u32,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) glyph: u32, // the bitmap of the glyph's cell, 0: not a glyph
}

const ORDER = array(0u, 1u, 2u, 0u, 2u, 3u);
const MIN_PIXELS = 16.0;
const MAX_PIXELS = 80.0;
const GLYPH_HEIGHT = 2.6; // of the bar's height
const GLYPH_MIN_BAR = 40.0; // pixels: narrower bars have no digits (BAR fades its glyphs sooner than its bars)

// 3 x 5 digits 0-9 and %, row by row from the top, the top left cell in bit 14.
const FONT = array<u32, 11>(
  0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u,
);

// The glyph quad `slot` (0: %, 1: units digit, 2: tens digit) of a build bar at `percent`: its
// bitmap, 0 where there is none (no tens digit under 10).
fn glyphOf(slot: u32, percent: u32) -> u32 {
  if (slot == 0u) { return FONT[10]; }
  if (slot == 1u) { return FONT[percent % 10u]; }
  return select(0u, FONT[percent / 10u], percent >= 10u);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let bar = bars[instance * 2u];
  let extra = bars[instance * 2u + 1u];
  let centre = frame.viewProjection * vec4f(bar.xyz, 1.0);
  let pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
  let high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
  let value = clamp(bar.w, 0.0, 1.0);
  let isBuild = extra.w > 0.5;
  let isGlyph = index >= 12u;
  let fill = index >= 6u && !isGlyph;
  let c = ORDER[index % 6u];
  let u = select(0.0, 1.0, c == 1u || c == 2u);
  let vUp = select(0.0, 1.0, c >= 2u);
  let down = -extra.z * (high + 2.0); // the row, below the one above
  // The fill sits inside the frame, a pixel in from its edges, and is as long as the value.
  let inset = select(0.0, 1.0, fill);
  var x = -0.5 * pixels + inset + u * select(pixels, (pixels - 2.0) * value, fill);
  var y = (vUp - 0.5) * (high - 2.0 * inset) + down;
  var glyph = 0u;
  if (isGlyph) {
    let slot = (index - 12u) / 6u;
    let tall = high * GLYPH_HEIGHT; // taller than the bar: a digit is 3 x 5 cells
    let wide = tall * 0.62;
    x = -0.5 * pixels - 3.0 - wide * f32(slot + 1u) + u * wide * 0.8;
    y = (vUp - 0.5) * tall + down;
    if (isBuild && pixels >= GLYPH_MIN_BAR) { glyph = glyphOf(slot, u32(value * 100.0)); }
  }
  let offset = vec2f(x, y) * 2.0 / frame.viewport.xy;
  var out: Out;
  out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
  if (centre.w <= 0.0 || (isGlyph && glyph == 0u)) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
  let warm = mix(vec3f(0.9, 0.1, 0.05), vec3f(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
  var colour = mix(warm, vec3f(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
  if (isBuild) { colour = vec3f(1.0); }
  out.colour = select(vec3f(0.05), colour, fill || isGlyph);
  out.team = u32(extra.y) % 256u;
  out.uv = vec2f(u, 1.0 - vUp);
  out.glyph = glyph;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (in.glyph != 0u) {
    let cell = vec2u(min(vec2f(2.0, 4.0), floor(in.uv * vec2f(3.0, 5.0))));
    if (((in.glyph >> (14u - (cell.y * 3u + cell.x))) & 1u) == 0u) { discard; }
  }
  if (frame.mode.x == 1u) { return classColour(CLASS_BAR, in.team); }
  return vec4f(in.colour, 1.0);
}
