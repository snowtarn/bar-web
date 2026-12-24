// The glow of shots, effects and nano streams (webgpu's include/shot-common.wgsl fs).
#include "include/fragment.glsl"

in vec4 vColour;
in vec2 vLocal;
flat in uint vClass;
flat in uint vRound;

const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const uint BOLT = 7u;
const uint COMET = 10u;
const uint LIGHTNING = 11u;

// BAR's thruster flame and glow, a piece of smoke, a bubble (webgpu's include/shot-common.wgsl
// flameGlow, thrusterGlow, smokeColour, bubbleColour, boltColour).
const vec3 FLAME_ROOT = vec3(1.0, 0.7, 0.4);
const vec3 FLAME_TAIL = vec3(1.0, 0.4, 0.1);
vec3 flameGlow(vec2 local) {
  float t = 1.0 - local.y;
  float d = abs(local.x) / mix(1.0, 0.25, t);
  if (lookOn(LOOK_SHOT_SHAPES)) d /= sqrt(min(t * 6.0, 1.0)) + 1e-3;
  if (d > 1.0) return vec3(0.0);
  vec3 colour = mix(FLAME_ROOT, FLAME_TAIL, smoothstep(0.0, 0.7, t));
  float blob = (1.0 - d * d) * pow(1.0 - t, 1.5);
  return colour * 2.0 * blob * (1.0 - smoothstep(0.6, 1.0, t));
}

const vec3 GLOW_COLOUR = vec3(0.1, 0.06, 0.012) * 1.1 * 0.3;
vec3 thrusterGlow(float d) {
  float g = 1.0 - d;
  return GLOW_COLOUR * g * g;
}

vec4 smokeColour(vec2 local, vec4 colour) {
  float a = colour.a * (1.0 - smoothstep(0.2, 1.0, abs(local.x)));
  return vec4(colour.rgb * a, a);
}

vec4 bubbleColour(float d, float alpha) {
  float rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
  float a = alpha * (0.25 * rim + 0.08);
  return vec4(vec3(0.8, 0.9, 1.0) * a * 1.2, a);
}

vec3 boltColour(float d, vec3 colour) {
  float edge = 1.0 - d * d;
  float core = 1.0 - smoothstep(0.1, 0.4, d);
  return (colour + core) * edge * edge;
}

// A shot in flight, a lightning (webgpu's cometDistance, cometColour, jagged, lightningColour).
float cometDistance(vec2 local, float perTail) {
  float behind = max(-local.y * perTail, 0.0);
  return length(vec2(local.x * (1.0 + behind * (1.0 - perTail)), max(local.y, behind)));
}

vec4 cometColour(float d, vec3 colour) {
  float edge = 1.0 - d * d;
  float core = 1.0 - smoothstep(0.0, 0.5, d);
  return vec4(mix(colour * 1.2, vec3(1.6), core * 0.8), 0.6) * edge * edge;
}

float hash(float x) {
  return fract(sin(x * 12.9898) * 43758.5453);
}

float jagged(float y) {
  return mix(hash(floor(y)), hash(floor(y) + 1.0), fract(y)) * 2.0 - 1.0;
}

vec3 lightningColour(vec2 local, vec4 colour) {
  float along = fract(local.y);
  float place = floor(local.y) * 31.0 + mod(floor(frame.shots.x * 0.5) * 17.0, 997.0);
  float bend = 0.4 * jagged(place + along * 11.0) + 0.14 * jagged(place + 400.0 + along * 29.0);
  float away = abs(local.x - bend * min(8.0 * min(along, 1.0 - along), 1.0));
  float body = 1.0 - smoothstep(0.3 * colour.a, 1.6 * colour.a, away);
  float glow = max(1.0 - 2.6 * away, 0.0);
  float core = 1.0 - smoothstep(0.0, 0.9 * colour.a, away);
  float hottest = max(colour.r, max(colour.g, colour.b));
  return colour.rgb * body + 0.6 * hottest * core + colour.rgb * 0.35 * glow * glow;
}

vec3 shapedGlow(float d, vec3 colour, float fade) {
  float core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
  float ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
  float fill = (1.0 - d * d) * 0.35;
  return (vec3(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}

void main() {
  float d = abs(vLocal.x);
  bool disc = vRound == 1u || vRound == SHAPED || vRound == GLOW || vRound == BUBBLE;
  if (disc) d = length(vec2(vLocal.x, vLocal.y * 2.0 - 1.0));
  if (vRound == COMET) d = cometDistance(vLocal, vColour.a);
  if (d > 1.0) discard;
  float glow = (1.0 - d * d) * (vRound == COMET ? 1.0 : vColour.a);
  bool trail = vRound == SMOKE || vRound == BUBBLE || vRound == GLOW;
  if (classMode()) {
    if (glow < 0.25 || trail) discard;
    fragColour = vec4(float(vClass) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  if (vRound == LIGHTNING) {
    fragColour = vec4(lightningColour(vLocal, vColour), 0.0);
    return;
  }
  if (vRound == COMET) {
    fragColour = cometColour(d, vColour.rgb);
    return;
  }
  if (vRound == SMOKE) {
    fragColour = smokeColour(vLocal, vColour);
    return;
  }
  if (vRound == BUBBLE) {
    fragColour = bubbleColour(d, vColour.a);
    return;
  }
  if (vRound == GLOW) {
    fragColour = vec4(thrusterGlow(d), 0.0);
    return;
  }
  if (vRound == BOLT) {
    fragColour = vec4(boltColour(d, vColour.rgb), 0.0);
    return;
  }
  // premultiplied, alpha 0: added to what is behind (blended one, one-minus-src-alpha)
  if (vRound == SHAPED) {
    fragColour = vec4(shapedGlow(d, vColour.rgb, vColour.a), 0.0);
    return;
  }
  if (vRound == FLAME) {
    fragColour = vec4(flameGlow(vLocal), 0.0);
    return;
  }
  fragColour = vec4(vColour.rgb * glow, 0.0);
}
