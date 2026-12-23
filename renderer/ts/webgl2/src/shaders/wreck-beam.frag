// The columns of light on commanders' wrecks (webgpu's wreck-beam.wgsl fs).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in vec4 vColour;

void main() {
  if (classMode()) discard;
  float one = vColour.a * (1.0 - sqrt(clamp(vLocal.y, 0.0, 1.0)));
  float both = 1.0 - (1.0 - one) * (1.0 - one);
  float a = both * (1.0 - smoothstep(0.7, 1.0, abs(vLocal.x)));
  fragColour = vec4(vColour.rgb * a, a);
}
