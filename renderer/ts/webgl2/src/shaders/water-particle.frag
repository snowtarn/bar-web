// The foam and spray at the water's surface (webgpu's water-particle.wgsl fs).
#include "include/fragment.glsl"
#include "include/noise.glsl"
#include "include/foam.glsl"

in vec4 vColour;
in vec2 vLocal;
in float vEmerged;
flat in uint vShape;
flat in float vSeed;

void main() {
  if (classMode() || vEmerged < 0.0 || dot(vLocal, vLocal) >= 1.0) discard;
  vec2 t = foamTexel(vShape, vLocal, vSeed);
  fragColour = vec4(vColour.rgb * t.x, vColour.a * t.y) * min(vEmerged, 1.0);
}
