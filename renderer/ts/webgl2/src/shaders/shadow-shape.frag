// Shadow shapes (webgpu's shadow-shape.wgsl).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in vec2 vSweep;
flat in vec2 vHalf;

const float DARKNESS = 0.5;
const float SOFT = 4.0;

float outside(vec2 p, vec2 halfSize, vec2 sweep) {
  vec2 sides = abs(p) - halfSize - abs(sweep);
  vec2 across = vec2(-sweep.y, sweep.x) / max(length(sweep), 1e-3);
  return max(max(sides.x, sides.y), abs(dot(p, across)) - dot(halfSize, abs(across)));
}

void main() {
  float shade = 1.0 - smoothstep(-SOFT, SOFT, outside(vLocal, vHalf, vSweep));
  if (classMode() || shade <= 0.0) discard;
  fragColour = vec4(0.0, 0.0, 0.0, DARKNESS * shade);
}
