// The jet flames of aircraft (webgpu's jet.wgsl fs).
#include "include/fragment.glsl"
#include "include/noise.glsl"

in vec2 vPlace;
flat in vec3 vColour;
flat in float vFlow;

float flame(float across, float along) {
  float flare = max(1.0 - along * 5.0, 0.0);
  float width = 0.68 * (1.0 - 0.8 * smoothstep(0.4, 1.0, along)) + 0.3 * flare * flare;
  float body = 1.0 - smoothstep(0.4 * width, width, abs(across));
  return 0.92 * pow(1.0 - along, 1.3) * body;
}

void main() {
  float across = vPlace.x;
  float along = vPlace.y;
  vec2 at = vec2(across * 0.5, vFlow - along);
  float sway = 0.4 * (noise(at * 5.0) - 0.5);
  float flicker = 0.04 + 0.07 * noise(at * 25.0);
  float light = flame(across + sway, along * (1.0 - flicker));
  if (classMode()) {
    if (light < 0.5) discard;
    fragColour = classColour(CLASS_EFFECT, 0u);
    return;
  }
  fragColour = vec4(light * vColour + pow(light, 5.0), 0.0);
}
