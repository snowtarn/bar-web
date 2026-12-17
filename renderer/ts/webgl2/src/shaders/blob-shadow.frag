// Blob shadows (webgpu's blob-shadow.wgsl).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in float vStrength;

void main() {
  if (classMode()) discard;
  float d = dot(vLocal, vLocal);
  if (d > 1.0) discard;
  fragColour = vec4(0.0, 0.0, 0.0, vStrength * (1.0 - d) * (1.0 - d));
}
