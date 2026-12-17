// The fog's fold (webgpu's fog-fold.wgsl, a compute pass there) into the next
// field texture (passes/fog.ts).
#include "include/precision.glsl"

out vec4 fragColour;
// A texel of the next field per fragment: what the fog showed (the previous
// field's shown blended towards its newest by `carried`), then the new grid's
// line of sight and radar cover filtered by a cubic B-spline over 4 x 4 cells.
uniform usampler2D grid;
uniform sampler2D shown;
uniform float carried;

const float PER_CELL = float(SCENE_FOG_TEXELS_PER_CELL);
const uint FOLD_LOS = 1u;
const uint RADAR_OR_SONAR = 12u;

vec2 cell(ivec2 c) {
  ivec2 size = textureSize(grid, 0);
  uint bits = texelFetch(grid, clamp(c, ivec2(0), size - 1), 0).r;
  return vec2((bits & FOLD_LOS) != 0u ? 1.0 : 0.0, (bits & RADAR_OR_SONAR) != 0u ? 1.0 : 0.0);
}

vec4 bspline(float f) {
  float g = 1.0 - f;
  return vec4(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, -3.0 * f * f * f + 3.0 * f * f + 3.0 * f + 1.0, f * f * f) / 6.0;
}

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 before = texelFetch(shown, id, 0);
  vec2 s = (vec2(id) + 0.5) / PER_CELL - 0.5;
  ivec2 first = ivec2(floor(s)) - 1;
  vec4 wx = bspline(fract(s.x));
  vec4 wy = bspline(fract(s.y));
  vec2 sum = vec2(0.0);
  for (int j = 0; j < 4; j++)
    for (int i = 0; i < 4; i++) sum += wx[i] * wy[j] * cell(first + ivec2(i, j));
  fragColour = vec4(mix(before.rg, before.ba, carried), sum);
}
