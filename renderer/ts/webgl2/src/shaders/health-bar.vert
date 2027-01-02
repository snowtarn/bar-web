// Bars (webgpu's health-bar.wgsl): a quad on screen around the unit, from two
// vec4 attributes (unit-batches.ts BAR_FLOATS), as BAR's gui_healthbars_gl4 has them.
//
// A dark frame and a fill: a health bar red to yellow to green; a build bar white, below it,
// with the percentage built as digits to its left (a 3 x 5 pixel font) when the bar is wide.
// An EMP bar has its paralysis so; a stunned unit's is full and flashes, with the seconds left.
// A shield's, a capture's and a wreck's have their percentage, a stockpile's how many are ready beside an
// arrow up, a reload an hourglass.
#include "include/vertex.glsl"

layout(location = 0) in vec4 bar;   // x y z value
layout(location = 1) in vec4 extra; // width, team, row, kind (unit-batches.ts Bar)
out vec3 vColour;
flat out uint vTeam;
out vec2 vUv;
flat out uint vGlyph;

const int ORDER[6] = int[6](0, 1, 2, 0, 2, 3);
const float MIN_PIXELS = 16.0;
const float MAX_PIXELS = 80.0;
const float GLYPH_HEIGHT = 2.6;
const float GLYPH_MIN_BAR = 40.0;
const uint FONT[14] = uint[14](
  0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u, 0x079Eu,
  0x2E92u, 0x7EBFu
);

const float BUILD = 1.0;
const float BUILD_TIME = 10.0;
const float EMP = 2.0;
const float PARALYSED = 3.0;
const float SHIELD = 4.0;
const float RELOAD = 5.0;
const float STOCKPILE = 6.0;
// The fill's colour by kind, empty and full (BAR's; a health bar has its own, a stockpile's is grey).
const vec3 EMPTY[10] = vec3[10](vec3(0.0), vec3(1.0), vec3(0.4, 0.4, 0.67), vec3(0.6, 0.6, 1.0),
  vec3(0.15, 0.4, 0.4), vec3(0.03, 0.4, 0.4), vec3(0.6), vec3(0.5, 0.25, 0.0),
  vec3(0.0, 1.0, 0.0), vec3(0.75, 0.15, 0.75));
const vec3 FULL[10] = vec3[10](vec3(0.0), vec3(1.0), vec3(0.6, 0.6, 1.0), vec3(0.6, 0.6, 1.0),
  vec3(0.3, 0.8, 0.8), vec3(0.05, 0.6, 0.6), vec3(0.8), vec3(1.0, 0.5, 0.0),
  vec3(0.85, 1.0, 0.85), vec3(1.0, 0.2, 1.0));
const float DECLINE_SECONDS = 40.0;

uint signOf(float kind) {
  if (kind == PARALYSED) return FONT[11];
  if (kind == STOCKPILE) return FONT[12];
  return kind == RELOAD ? FONT[13] : FONT[10];
}

uint glyphOf(int slot, uint number, float kind) {
  if (slot == 0) return signOf(kind);
  if (kind == RELOAD) return 0u;
  if (slot == 1) return FONT[number % 10u];
  return number >= 10u ? FONT[number / 10u % 10u] : 0u;
}

void main() {
  int index = gl_VertexID;
  vec4 centre = frame.viewProjection * vec4(bar.xyz, 1.0);
  float pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
  float high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
  bool stunned = extra.w == PARALYSED;
  bool stocked = extra.w == STOCKPILE;
  float value = stocked ? fract(bar.w) : clamp(bar.w, 0.0, 1.0);
  float number = stunned ? (bar.w - 1.0) * DECLINE_SECONDS : value * 100.0;
  if (stocked) number = min(floor(bar.w), 99.0);
  bool estimate = extra.w == BUILD_TIME;
  bool isGlyph = estimate || index >= 12;
  bool fill = index >= 6 && !isGlyph;
  int c = ORDER[index % 6];
  float u = c == 1 || c == 2 ? 1.0 : 0.0;
  float vUp = c >= 2 ? 1.0 : 0.0;
  float tall = high * GLYPH_HEIGHT; // taller than the bar: a digit is 3 x 5 cells
  bool numbered = pixels >= GLYPH_MIN_BAR;
  // The row, below the one above; far enough for the digits of both where every row may have some.
  float down = -extra.z * (numbered && !estimate && extra.w >= SHIELD ? tall + 2.0 : high + 2.0);
  float inset = fill ? 1.0 : 0.0;
  float x = -0.5 * pixels + inset + u * (fill ? (pixels - 2.0) * value : pixels);
  float y = (vUp - 0.5) * (high - 2.0 * inset) + down;
  uint glyph = 0u;
  if (estimate) {
    // All five quads are glyphs, to the right of the bar: up to four digits and s.
    int slot = index / 6;
    uint seconds = uint(bar.w);
    int digits = seconds >= 1000u ? 4 : seconds >= 100u ? 3 : seconds >= 10u ? 2 : 1;
    float wide = tall * 0.62;
    x = 0.5 * pixels + 3.0 + wide * (float(slot) + u * 0.8);
    y = (vUp - 0.5) * tall + down;
    if (numbered && slot <= digits) {
      uint divisor = digits - slot == 4 ? 1000u : digits - slot == 3 ? 100u : digits - slot == 2 ? 10u : 1u;
      glyph = slot == digits ? FONT[11] : FONT[seconds / divisor % 10u];
    }
  } else if (isGlyph) {
    int slot = (index - 12) / 6;
    float wide = tall * 0.62;
    x = -0.5 * pixels - 3.0 - wide * float(slot + 1) + u * wide * 0.8;
    y = (vUp - 0.5) * tall + down;
    bool untold = stunned && bar.w == 1.0; // a recording does not say for how long
    if (extra.w >= BUILD && numbered && !untold) glyph = glyphOf(slot, uint(number), extra.w);
  }
  vec2 offset = vec2(x, y) * 2.0 / frame.viewport.xy;
  gl_Position = centre.w <= 0.0 || (isGlyph && glyph == 0u) ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
  vec3 warm = mix(vec3(0.9, 0.1, 0.05), vec3(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
  vec3 colour = mix(warm, vec3(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
  if (!estimate && extra.w >= BUILD) colour = mix(EMPTY[int(extra.w)], FULL[int(extra.w)], value);
  if (isGlyph && extra.w >= EMP) colour = vec3(1.0);
  bool flash = stunned && mod(frame.shots.x, 10.0) > 4.0;
  vColour = fill || isGlyph ? colour : vec3(flash ? 0.55 : 0.05);
  vTeam = uint(extra.y) % 256u;
  vUv = vec2(u, 1.0 - vUp);
  vGlyph = glyph;
}
