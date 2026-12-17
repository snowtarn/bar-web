// Bars (webgpu's health-bar.wgsl).
#include "include/fragment.glsl"

in vec3 vColour;
flat in uint vTeam;
in vec2 vUv;
flat in uint vGlyph;

void main() {
  if (vGlyph != 0u) {
    uvec2 cell = uvec2(min(vec2(2.0, 4.0), floor(vUv * vec2(3.0, 5.0))));
    if (((vGlyph >> (14u - (cell.y * 3u + cell.x))) & 1u) == 0u) discard;
  }
  fragColour = classMode() ? classColour(CLASS_BAR, vTeam) : vec4(vColour, 1.0);
}
