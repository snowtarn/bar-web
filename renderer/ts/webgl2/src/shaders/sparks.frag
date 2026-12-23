// Bursts of sparks and of EMP lightning (webgpu's sparks.wgsl fs).
#include "include/fragment.glsl"

in float vAcross;
flat in vec2 vLight;

void main() {
  float x = abs(vAcross);
  float core = 1.0 - smoothstep(0.07, 0.2, x);
  float glow = (1.0 - x) * (1.0 - x) * 0.7;
  if (classMode()) {
    if (core * vLight.x < 0.5) discard;
    fragColour = classColour(CLASS_EFFECT, 0u);
    return;
  }
  vec3 colour = mix(vec3(1.0, 0.55, 0.2), vec3(0.4, 0.6, 1.0), vLight.y);
  vec3 heart = mix(vec3(1.0, 0.85, 0.6), vec3(0.8, 0.9, 1.0), vLight.y);
  fragColour = vec4((colour * glow + heart * core) * vLight.x, 0.0);
}
