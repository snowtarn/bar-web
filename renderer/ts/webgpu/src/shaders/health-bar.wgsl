// Bars above units, as BAR's gui_healthbars_gl4 has them: a dark frame and a fill, facing the
// screen, on top of everything. A health bar fills red to yellow to green; a build bar (below
// it, white) has the percentage built as digits to its left (a 3 x 5 pixel font), when the bar
// is wide enough, as a unit's EMP bar has its paralysis; a stunned unit's bar is full and flashes,
// with the seconds until it wakes. A shield's, a capture's and a wreck's bars have their percentage,
// a stockpile's how many are ready beside an arrow up, a reload an hourglass. 30 vertices per bar
// (frame, fill, three glyph quads); the glyphs are degenerate on a health bar. Width from the unit's size on screen.
#include "include/frame.wgsl"

@group(0) @binding(1) var<storage, read> bars: array<vec4f>; // x y z value, width team row kind (unit-batches.ts Bar)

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

// 3 x 5 digits 0-9, %, s, an arrow up and an hourglass, row by row from the top, the top left cell in bit 14.
const FONT = array<u32, 14>(
  0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u, 0x079Eu,
  0x2E92u, 0x7EBFu,
);

const BUILD = 1.0;
const BUILD_TIME = 10.0;
const EMP = 2.0;
const PARALYSED = 3.0;
const SHIELD = 4.0;
const RELOAD = 5.0;
const STOCKPILE = 6.0;
// The fill's colour by kind, empty and full (BAR's; a health bar has its own, a stockpile's is grey).
const EMPTY = array(vec3f(0.0), vec3f(1.0), vec3f(0.4, 0.4, 0.67), vec3f(0.6, 0.6, 1.0),
  vec3f(0.15, 0.4, 0.4), vec3f(0.03, 0.4, 0.4), vec3f(0.6), vec3f(0.5, 0.25, 0.0),
  vec3f(0.0, 1.0, 0.0), vec3f(0.75, 0.15, 0.75));
const FULL = array(vec3f(0.0), vec3f(1.0), vec3f(0.6, 0.6, 1.0), vec3f(0.6, 0.6, 1.0),
  vec3f(0.3, 0.8, 0.8), vec3f(0.05, 0.6, 0.6), vec3f(0.8), vec3f(1.0, 0.5, 0.0),
  vec3f(0.85, 1.0, 0.85), vec3f(1.0, 0.2, 1.0));
const DECLINE_SECONDS = 40.0; // BAR's paralysis: a unit's full health of it wears off in this time

// The sign beside a bar of `kind`: %, s, an arrow up or an hourglass.
fn signOf(kind: f32) -> u32 {
  if (kind == PARALYSED) { return FONT[11]; }
  if (kind == STOCKPILE) { return FONT[12]; }
  return select(FONT[10], FONT[13], kind == RELOAD);
}

// The glyph quad `slot` (0: the sign, 1: units digit, 2: tens digit) of a bar that says
// `number`: its bitmap, 0 where there is none (no tens digit under 10, no number on a reload).
fn glyphOf(slot: u32, number: u32, kind: f32) -> u32 {
  if (slot == 0u) { return signOf(kind); }
  if (kind == RELOAD) { return 0u; }
  if (slot == 1u) { return FONT[number % 10u]; }
  return select(0u, FONT[number / 10u % 10u], number >= 10u);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let bar = bars[instance * 2u];
  let extra = bars[instance * 2u + 1u];
  let centre = frame.viewProjection * vec4f(bar.xyz, 1.0);
  let pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
  let high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
  let stunned = extra.w == PARALYSED;
  let stocked = extra.w == STOCKPILE;
  let value = select(clamp(bar.w, 0.0, 1.0), fract(bar.w), stocked);
  var number = select(value * 100.0, (bar.w - 1.0) * DECLINE_SECONDS, stunned);
  if (stocked) { number = min(floor(bar.w), 99.0); }
  let estimate = extra.w == BUILD_TIME;
  let isGlyph = estimate || index >= 12u;
  let fill = index >= 6u && !isGlyph;
  let c = ORDER[index % 6u];
  let u = select(0.0, 1.0, c == 1u || c == 2u);
  let vUp = select(0.0, 1.0, c >= 2u);
  let tall = high * GLYPH_HEIGHT; // taller than the bar: a digit is 3 x 5 cells
  let numbered = pixels >= GLYPH_MIN_BAR;
  // The row, below the one above; far enough for the digits of both where every row may have some.
  let down = -extra.z * select(high + 2.0, tall + 2.0, numbered && !estimate && extra.w >= SHIELD);
  // The fill sits inside the frame, a pixel in from its edges, and is as long as the value.
  let inset = select(0.0, 1.0, fill);
  var x = -0.5 * pixels + inset + u * select(pixels, (pixels - 2.0) * value, fill);
  var y = (vUp - 0.5) * (high - 2.0 * inset) + down;
  var glyph = 0u;
  if (estimate) {
    // All five quads are glyphs, to the right of the bar: up to four digits and s.
    let slot = index / 6u;
    let seconds = u32(bar.w);
    let digits = 1u + u32(seconds >= 10u) + u32(seconds >= 100u) + u32(seconds >= 1000u);
    let wide = tall * 0.62;
    x = 0.5 * pixels + 3.0 + wide * (f32(slot) + u * 0.8);
    y = (vUp - 0.5) * tall + down;
    if (numbered && slot <= digits) {
      let divisor = array(1u, 1u, 10u, 100u, 1000u)[digits - slot];
      glyph = select(FONT[seconds / divisor % 10u], FONT[11], slot == digits);
    }
  } else if (isGlyph) {
    let slot = (index - 12u) / 6u;
    let wide = tall * 0.62;
    x = -0.5 * pixels - 3.0 - wide * f32(slot + 1u) + u * wide * 0.8;
    y = (vUp - 0.5) * tall + down;
    let untold = stunned && bar.w == 1.0; // a recording does not say for how long
    if (extra.w >= BUILD && numbered && !untold) { glyph = glyphOf(slot, u32(number), extra.w); }
  }
  let offset = vec2f(x, y) * 2.0 / frame.viewport.xy;
  var out: Out;
  out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
  if (centre.w <= 0.0 || (isGlyph && glyph == 0u)) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
  let warm = mix(vec3f(0.9, 0.1, 0.05), vec3f(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
  var colour = mix(warm, vec3f(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
  if (!estimate && extra.w >= BUILD) { colour = mix(EMPTY[u32(extra.w)], FULL[u32(extra.w)], value); }
  if (isGlyph) { colour = select(colour, vec3f(1.0), extra.w >= EMP); }
  let flash = stunned && frame.shots.x % 10.0 > 4.0;
  out.colour = select(vec3f(select(0.05, 0.55, flash)), colour, fill || isGlyph);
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
