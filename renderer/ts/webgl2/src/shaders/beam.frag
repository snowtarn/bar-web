// Laser beams (webgpu's beam.wgsl fs).
#include "include/fragment.glsl"

in vec2 vPlace;
flat in vec3 vColour;
flat in vec4 vSize;
flat in vec4 vLight;

const float HIT = -2.0;
const float GLOW_WIDTH = 8.0;
const float WIDE_GLOW = 13.0;
const float WIDER = 1.35;
const float COVERING = 0.75;
const float PULSE_WIDTH = 2.0;
const float PULSE_SPEED = 950.0;
const float PULSE_SPACING = 200.0;
const float PULSE_LENGTH = 35.0;

vec3 hot(float d, float pixelSize) {
  float core = 1.0 - smoothstep(0.02 - pixelSize * 0.5, max(0.44, 0.02 + pixelSize), d);
  return mix(vColour, min(vColour + 0.5, vec3(1.0)), core) * 1.5 * (1.0 + 1.1 * core);
}

float flareShape(vec2 p, float pixelSize) {
  float disc = 1.0 - smoothstep(0.09, 0.24, length(p));
  float thin = max(0.04, pixelSize);
  float streak = (1.0 - abs(p.x)) * (1.0 - smoothstep(0.0, thin, abs(p.y))) * 0.04 / thin;
  return max(disc, streak);
}

float hitShape(float r) {
  float soft = max(1.0 - r, 0.0);
  return pow(soft, 3.0) * 0.45 + (1.0 - smoothstep(0.05, 0.25, r)) * 0.55;
}

float pulsesAt(float y, float len, float phase, float seconds) {
  float at = (y - seconds * PULSE_SPEED) / PULSE_SPACING - phase;
  float uneven = (fract(floor(at + 0.5) * 0.618 + phase) - 0.5) * 0.3;
  float away = (fract(at + uneven + 0.5) - 0.5) * PULSE_SPACING / PULSE_LENGTH;
  return exp(-0.5 * away * away) * (1.0 - smoothstep(len - 2.0 * PULSE_LENGTH, len, y));
}

void main() {
  float pixelSize = vSize.w;
  float len = vSize.x;
  if (len < 0.0) { // the flare or the hit
    float r = length(vPlace);
    float shape = len == HIT ? hitShape(r) * vLight.x : flareShape(vPlace, pixelSize);
    if (classMode()) {
      if (shape < 0.5) discard;
      fragColour = classColour(CLASS_EFFECT, 0u);
      return;
    }
    fragColour = vec4(hot(r, pixelSize) * shape, 0.0);
    return;
  }
  float x = abs(vPlace.x);
  float y = vPlace.y;
  float share = clamp(y / len, 0.0, 1.0);
  float seconds = frame.shots.x / 30.0;
  float shimmer = sin(seconds * 40.0 + (vLight.w + share) * 6.28);
  float width = vSize.y * (1.0 - 0.3 * share) * (1.0 + 0.13 * shimmer);
  float body = max(width, vSize.z);
  float coverage = look(LOOK_SHOTS) ? min(width * WIDER / body, 1.0) : width / body;
  float d = x / body;
  bool inside = y >= 0.0 && y <= len;
  if (classMode()) {
    if (!inside || d > 0.7 || vLight.x < 0.25) discard;
    fragColour = classColour(CLASS_EFFECT, 0u);
    return;
  }
  vec3 light = vec3(0.0);
  float cover = 0.0; // of the bright ground behind it, on which red would hardly show
  if (inside) {
    float edge = max(1.0 - d * d, 0.0);
    float strip = 0.83 * edge * edge * edge * (1.0 - smoothstep(0.93, 1.0, share));
    light = hot(d, pixelSize / body) * strip * sqrt(coverage);
    if (look(LOOK_SHOTS)) cover = COVERING * strip;
    float across = x / (body * mix(0.3, PULSE_WIDTH, coverage));
    float pulse = pulsesAt(y, len, vLight.w, seconds) * (1.0 - smoothstep(0.3, 1.0, across));
    light += vColour * pulse * 3.3 * coverage * vLight.x;
  }
  float past = y - clamp(y, 0.0, len);
  float glow = max(1.0 - length(vec2(x, past)) / (vSize.y * (look(LOOK_SHOTS) ? WIDE_GLOW : GLOW_WIDTH)), 0.0);
  light += vColour * pow(glow, 1.8) * (look(LOOK_SHOTS) ? 0.4 : 0.17) * vLight.z;
  fragColour = vec4(light, cover) * vLight.x * (1.0 - vLight.y * share);
}
