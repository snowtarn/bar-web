// Shadow shapes (webgpu's shadow-shape.wgsl).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in vec2 vSweep;
flat in vec2 vHalf;
flat in float vGround;

const float DARKNESS = 0.5;
const float SOFT = 4.0;
const float HALO = 0.8;

float halo(vec2 p, vec2 halfSize) {
  float near = 1.0 - clamp((length(p / halfSize) - 0.7) / HALO, 0.0, 1.0);
  return near * near * (3.0 - 2.0 * near);
}

float outside(vec2 p, vec2 halfSize, vec2 sweep) {
  vec2 sides = abs(p) - halfSize - abs(sweep);
  vec2 across = vec2(-sweep.y, sweep.x) / max(length(sweep), 1e-3);
  return max(max(sides.x, sides.y), abs(dot(p, across)) - dot(halfSize, abs(across)));
}

void main() {
  float shade = 1.0 - smoothstep(-SOFT, SOFT, outside(vLocal, vHalf, vSweep));
  if (look(LOOK_SHADOWS)) shade = vGround * halo(vLocal, vHalf);
  if (classMode() || shade <= 0.0) discard;
  fragColour = vec4(0.0, 0.0, 0.0, DARKNESS * shade);
}
