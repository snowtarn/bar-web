// The orbs in reactors, junos and shield generators (webgpu's orb.wgsl fs).
#include "include/fragment.glsl"

in vec3 vOut;
in vec3 vToEye;
flat in vec3 vRim;
flat in vec3 vHeart;
flat in vec3 vState; // damage, seconds, the seed of its noise

const float PI = 3.14159265;

float cell(vec2 p, float seed) {
  vec3 q = fract(vec3(p, seed) * 44.38975);
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float low = mix(cell(i, seed), cell(i + vec2(1.0, 0.0), seed), u.x);
  float high = mix(cell(i + vec2(0.0, 1.0), seed), cell(i + vec2(1.0, 1.0), seed), u.x);
  return mix(low, high, u.y);
}

// Four octaves; without FX_UNIT_STATE_NOISE (the low preset) two, and the others' mean.
float cloud(vec2 p, float seed) {
  float coarse = 0.64 * noise(p, seed) + 0.512 * noise(p * 1.8, seed);
  if (!effect(FX_UNIT_STATE_NOISE)) { return coarse + 0.3686; }
  return coarse + 0.4096 * noise(p * 3.24, seed) + 0.32768 * noise(p * 5.832, seed);
}

// How bright the lightning is at `around` the ball (0..1) and `height` (0..1).
float arcs(float around, float height, vec3 state) {
  float time = state.y;
  float seed = state.z;
  float mirrored = 1.0 - abs(fract(around) * 2.0 - 1.0); // there and back, so that it has no seam
  vec2 bend = vec2(mirrored, height) * 3.0 + vec2(time * 0.3, time * 0.17);
  vec2 at = vec2(mirrored + cloud(bend, seed) * 0.04, height + cloud(bend + vec2(7.3, 3.1), seed) * 0.03) * 2.0 - 1.0;
  float strength = 0.06 + 0.18 * state.x;
  int count = effect(FX_UNIT_STATE_NOISE) ? 4 : 2; // on either side
  float light = 0.1;
  for (int k = -count; k <= count; k++) {
    float x = at.x - 0.16 * float(k);
    float y = at.y + 2.0 * float(k);
    light += abs(strength / (x + 3.0 * cloud(vec2(x + time, y + 0.3 * time), seed) - 1.9));
  }
  return light;
}

// `n` as a place on the globe: around and up, 0..1.
vec2 globe(vec3 n) {
  return vec2(atan(n.z, n.x) / (2.0 * PI) + 0.5, 1.0 - acos(clamp(n.y, -1.0, 1.0)) / PI);
}

void main() {
  if (classMode()) {
    fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 n = normalize(vOut);
  float time = vState.y;
  float facing = clamp(dot(n, normalize(vToEye)), 0.0, 1.0);
  // The exposed solar fan has a soft team-coloured glow, without the reactor arcs.
  if (vState.x < 0.0) {
    float light = -vState.x * pow(facing, 4.0);
    fragColour = vec4((vRim + vec3(0.25)) * light, 0.0);
    return;
  }
  vec3 base = mix(vRim, vHeart, facing);
  vec2 spin = vec2(cos(time * 0.5), sin(time * 0.5));
  vec3 turned = vec3(n.x * spin.x + n.z * spin.y, n.y, n.z * spin.x - n.x * spin.y);
  float pole = smoothstep(0.45, 0.85, abs(n.y));
  float light = 0.0;
  // near the poles the globe laid on its side, whose poles are elsewhere
  if (pole < 1.0) { vec2 at = globe(turned); light += arcs(at.x, at.y, vState) * (1.0 - pole); }
  if (pole > 0.0) { vec2 at = globe(vec3(turned.x, -turned.z, turned.y)); light += arcs(at.x, at.y, vState) * pole; }
  float peak = clamp(light, 0.0, 3.0) / 3.0;
  vec3 colour = base * light * mix(vec3(1.0), mix(base, vec3(1.0), 0.35) / (base + 0.001), peak);
  colour += base * (pow(1.0 - facing, 2.5) * 0.8 + facing * facing * 0.6);
  colour *= 1.2 * (1.0 + 0.08 * sin(time * 2.3) + 0.05 * sin(time * 5.7));
  float alpha = min(length(colour), 1.0);
  fragColour = vec4(min(colour, vec3(1.0)) * alpha, alpha);
}
