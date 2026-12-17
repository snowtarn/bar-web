// Order lines (webgpu's order.wgsl).
#include "include/fragment.glsl"

in vec4 vColour;
in float vAlong;
flat in float vDashed;

const float DASH = 16.0;
const float GAP = 0.25;

void main() {
  if (vDashed > 0.5) {
    float time = frame.shots.x > -1e30 ? frame.shots.x : 0.0;
    if (fract((vAlong - time) / DASH) < GAP) discard;
  }
  fragColour = classMode() ? classColour(CLASS_ORDER, 0u) : vColour;
}
