// The dark ground under wrecks (webgpu's ground-blob.wgsl fs).
#include "include/fragment.glsl"

in vec2 vAt; // from its middle, elmos
flat in vec4 vShape; // half sizes, fade, opacity

void main() {
  if (classMode()) discard;
  float round = min(vShape.x, vShape.y) * 0.7;
  float beyond = length(max(abs(vAt) - vShape.xy + round, vec2(0.0))) - round;
  float near = max(1.0 - max(beyond, 0.0) / vShape.z, 0.0);
  fragColour = vec4(0.0, 0.0, 0.0, vShape.w * near * near);
}
