// Bars (webgpu's health-bar.wgsl): a quad on screen around the unit, from two
// vec4 attributes (unit-batches.ts BAR_FLOATS), as BAR's gui_healthbars_gl4 has them.
//
// A dark frame and a fill: a health bar red to yellow to green; a build bar white, below it,
// with the percentage built as digits to its left (a 3 x 5 pixel font) when the bar is wide.
#include "include/vertex.glsl"

layout(location = 0) in vec4 bar;   // x y z value
layout(location = 1) in vec4 extra; // width, team, row, build
out vec3 vColour;
flat out uint vTeam;
out vec2 vUv;
flat out uint vGlyph;

const int ORDER[6] = int[6](0, 1, 2, 0, 2, 3);
const float MIN_PIXELS = 16.0;
const float MAX_PIXELS = 80.0;
const float GLYPH_HEIGHT = 2.6;
const float GLYPH_MIN_BAR = 40.0;
const uint FONT[11] = uint[11](
  0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u
);

uint glyphOf(int slot, uint percent) {
  if (slot == 0) return FONT[10];
  if (slot == 1) return FONT[percent % 10u];
  return percent >= 10u ? FONT[percent / 10u] : 0u;
}

void main() {
  int index = gl_VertexID;
  vec4 centre = frame.viewProjection * vec4(bar.xyz, 1.0);
  float pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
  float high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
  float value = clamp(bar.w, 0.0, 1.0);
  bool isBuild = extra.w > 0.5;
  bool isGlyph = index >= 12;
  bool fill = index >= 6 && !isGlyph;
  int c = ORDER[index % 6];
  float u = c == 1 || c == 2 ? 1.0 : 0.0;
  float vUp = c >= 2 ? 1.0 : 0.0;
  float down = -extra.z * (high + 2.0);
  float inset = fill ? 1.0 : 0.0;
  float x = -0.5 * pixels + inset + u * (fill ? (pixels - 2.0) * value : pixels);
  float y = (vUp - 0.5) * (high - 2.0 * inset) + down;
  uint glyph = 0u;
  if (isGlyph) {
    int slot = (index - 12) / 6;
    float tall = high * GLYPH_HEIGHT; // taller than the bar: a digit is 3 x 5 cells
    float wide = tall * 0.62;
    x = -0.5 * pixels - 3.0 - wide * float(slot + 1) + u * wide * 0.8;
    y = (vUp - 0.5) * tall + down;
    if (isBuild && pixels >= GLYPH_MIN_BAR) glyph = glyphOf(slot, uint(value * 100.0));
  }
  vec2 offset = vec2(x, y) * 2.0 / frame.viewport.xy;
  gl_Position = centre.w <= 0.0 || (isGlyph && glyph == 0u) ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
  vec3 warm = mix(vec3(0.9, 0.1, 0.05), vec3(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
  vec3 colour = mix(warm, vec3(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
  if (isBuild) colour = vec3(1.0);
  vColour = fill || isGlyph ? colour : vec3(0.05);
  vTeam = uint(extra.y) % 256u;
  vUv = vec2(u, 1.0 - vUp);
  vGlyph = glyph;
}
