// Ground plates (webgpu's ground-plate.wgsl).
#include "include/fragment.glsl"

uniform sampler2D atlas;
in vec2 vUv;
flat in float vAlpha;

void main() {
  if (classMode()) discard;
  vec4 plate = texture(atlas, vUv);
  float glow = max(-0.2, sin(frame.waterFresnel.z * 2.0 / 30.0)) + 1.2;
  fragColour = vec4(plate.rgb * glow, plate.a * vAlpha);
}
