// A unit's square on the minimap (webgpu's minimap.wgsl).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in vec3 vColour;
flat in float vHollow;
flat in float vHalf;

void main() {
  float inside = vHalf - max(abs(vLocal.x), abs(vLocal.y));
  if (vHollow > 0.0 && inside > vHollow) discard;
  fragColour = vec4(vColour, 1.0);
}
