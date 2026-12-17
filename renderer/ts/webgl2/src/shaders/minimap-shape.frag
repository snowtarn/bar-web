// A minimap shape's fill and outline (webgpu's minimap.wgsl fsShape).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in vec2 vHalf;
flat in vec4 vFill;
flat in vec4 vLine;
flat in vec2 vParams;

// How far the point is outside the shape, in pixels (negative inside).
float outside() {
  if (vParams.x == 1.0) {
    vec2 q = abs(vLocal) - vHalf;
    return max(q.x, q.y);
  }
  return (length(vLocal / vHalf) - 1.0) * min(vHalf.x, vHalf.y);
}

void main() {
  float d = outside();
  if (d > 0.0) discard;
  fragColour = d > -vParams.y ? vLine : vFill;
}
