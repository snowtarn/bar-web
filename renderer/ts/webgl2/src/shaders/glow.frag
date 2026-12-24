// The glow of shots, effects and nano streams (webgpu's include/shot-common.wgsl fs).
#include "include/fragment.glsl"
#include "include/noise.glsl"

in vec4 vColour;
in vec2 vLocal;
flat in uint vClass;
flat in uint vRound;
in vec3 vPlace;

const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const uint HALO = 8u;
const uint BLAZE = 9u;
const uint COMET = 10u;
const uint WAKE = 15u;
const uint LIGHTNING = 11u;
const uint STREAK = 12u;
const uint SHELL = 13u;
const uint SHELL_GLOW = 14u;

// BAR's thruster flame and glow, a piece of smoke, a bubble (webgpu's include/shot-common.wgsl
// flameGlow, thrusterGlow, smokeColour, bubbleColour).
const vec3 FLAME_ROOT = vec3(1.0, 0.7, 0.4);
const vec3 FLAME_TAIL = vec3(1.0, 0.4, 0.1);
vec3 flameGlow(vec2 local) {
  float t = 1.0 - local.y;
  float d = min(abs(local.x) / (mix(1.0, 0.35, smoothstep(0.15, 0.8, t)) * smoothstep(-0.15, 0.15, t)), 1.0);
  vec3 colour = mix(FLAME_ROOT, FLAME_TAIL, smoothstep(0.0, 0.7, t));
  float blob = (1.0 - d * d) * (1.0 - d * d) * smoothstep(-0.03, 0.15, t);
  return colour * 2.0 * blob * (1.0 - smoothstep(0.55, 1.0, t));
}

// A torpedo's wake (webgpu's wakeGlow).
const vec3 WAKE_ROOT = vec3(0.70, 0.95, 1.25);
const vec3 WAKE_TAIL = vec3(0.16, 0.34, 0.68);
vec3 wakeGlow(vec2 local, float seed) {
  float t = 1.0 - local.y;
  float uneven = noise(vec2(14.0 * t + seed, 1.3 * local.x + seed)) - 0.5;
  float d = min(abs(local.x + 0.5 * uneven) / mix(0.9, 0.35, t), 1.0);
  float blob = (1.0 - d * d) * (1.0 - d * d) * (1.0 + uneven);
  return mix(WAKE_ROOT, WAKE_TAIL, smoothstep(0.0, 0.8, t)) * blob * (1.0 - smoothstep(0.35, 1.0, t)) * smoothstep(0.0, 0.08, t);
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

#ifdef LOOKS
// A piece of trail as a round, lumpy column in the sun (webgpu's trailSmoke).
vec4 trailSmoke() {
  vec3 at = vPlace / 9.0;
  float n = noise(at.xz + at.y * 0.7) * 0.6 + noise(at.xz * 2.3 - at.y * 1.6) * 0.4;
  float d = abs(vLocal.x) + 0.7 * (n - 0.5);
  float thick = 1.0 - smoothstep(0.2, 0.9, d);
  float round_ = 0.55 + 0.45 * n - 0.35 * vLocal.x * sign(frame.sun.x);
  vec3 tone = mix(0.22, 0.8, vColour.r) * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(round_, 0.0));
  float a = vColour.a * thick;
  return vec4(tone * a, a);
}

vec3 streakColour(float d, vec3 colour) {
  float near = 1.0 - d;
  return colour * near * near * (0.4 + 0.5 * near * near);
}

// The rounds only the looks have (webgpu's fs), and the smoke as they draw it.
bool lookRound(float d) {
  if (vRound == STREAK) fragColour = vec4(streakColour(d, vColour.rgb), 0.0);
  else if (vRound == HALO) fragColour = vec4(vColour.rgb * (vColour.a * pow(1.0 - d, 2.2)), 0.0);
  else if (vRound == SMOKE && look(LOOK_SMOKE)) fragColour = trailSmoke();
  else return false;
  return true;
}
#endif

vec4 bubbleColour(float d, float alpha) {
  float rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
  float a = alpha * (0.25 * rim + 0.08);
  return vec4(vec3(0.8, 0.9, 1.0) * a * 1.2, a);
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

// A shell's plasma and the streak behind it (webgpu's shellColour, shellTrail).
vec4 shellTrail(vec2 at, vec3 place) {
  if (place.x <= 0.0) return vec4(0.0);
  float t = clamp(-at.y / place.x, 0.0, 1.0);
  float across = max(1.0 - length(vec2(at.x / (place.y * (1.0 - 0.8 * t)), 4.0 * max(at.y, 0.0))), 0.0);
  float glow = smoothstep(0.0, 0.5, across) * (1.0 - t * t);
  float heat = smoothstep(0.1, 0.55, across * (1.0 - t));
  return vec4(mix(vec3(1.1, 0.42, 0.1), vec3(1.8, 1.45, 0.7), heat) * glow, 0.85 * glow);
}

const float SHELL_REACH = 1.11;
vec4 shellColour(vec2 at, vec4 colour, vec3 place) {
  vec4 trail = shellTrail(at, place);
  float away = length(vec2(at.x * (1.0 + 0.3 * max(-at.y, 0.0)), at.y * (1.0 + 2.0 * max(at.y, 0.0))));
  if (away > SHELL_REACH) return trail;
  float seed = colour.a * 97.0;
  float run = mod(frame.shots.x, 64.0) * 1.7;
  float grain = 0.5 * noise(at * vec2(9.0, 8.0) + vec2(seed, run)) + 0.5 * noise(at * vec2(23.0, 17.0) + vec2(-seed, 2.3 * run));
  float d = away + mix(0.3, 0.85, place.z) * (grain - 0.5);
  float body = 1.0 - smoothstep(0.33, 0.68, d);
  float core = 1.0 - smoothstep(0.1, 0.52, d);
  vec3 hot = min(colour.rgb + 0.4, vec3(1.0)) * 2.0;
  return vec4(mix(colour.rgb * 1.3, hot, core) * body + trail.rgb, max(0.85 * body, trail.a));
}

float hash(float x) {
  return fract(sin(x * 12.9898) * 43758.5453);
}

float jagged(float y) {
  return mix(hash(floor(y)), hash(floor(y) + 1.0), fract(y)) * 2.0 - 1.0;
}

vec3 lightningColour(vec2 local, vec4 colour) {
  float along = fract(local.y);
  float place = floor(local.y) * 61.0;
  float ends = min(8.0 * min(along, 1.0 - along), 1.0);
  float bend = 0.4 * jagged(place + along * 13.0) + 0.2 * jagged(place + 5000.0 + along * 37.0);
  float away = abs(local.x - bend * ends);
  float body = 1.0 - smoothstep(0.3 * colour.a, 1.6 * colour.a, away);
  float glow = max(1.0 - 2.6 * away, 0.0);
  float core = 1.0 - smoothstep(0.0, 0.9 * colour.a, away);
  float hottest = max(colour.r, max(colour.g, colour.b));
  return colour.rgb * body + 0.6 * hottest * core + colour.rgb * 0.35 * glow * glow * ends;
}

// A flame thrower's fire (webgpu's fireColour, threads, blazeColour).
vec3 fireColour(float heat) {
  return vec3(1.4 * smoothstep(0.0, 0.5, heat), 1.1 * smoothstep(0.0, 0.9, heat), 0.03 + 0.8 * smoothstep(0.7, 1.3, heat));
}

float threads(vec2 at, vec2 run, float seed) {
  if (!effect(FX_FINE_FIRE)) return 0.25 + 0.5 * noise(at * vec2(4.6, 2.7) - 1.4 * run + seed * 97.0);
  return 0.6 * noise(at * vec2(3.2, 1.9) - run + seed * 97.0) + 0.4 * noise(at * vec2(8.5, 4.8) - 2.4 * run + seed * 31.0);
}

const float LOW_BLAZE_END = 0.88; // as projectile.vert has it
const vec3 SOOT = vec3(0.045, 0.04, 0.038);
vec4 blazeColour(vec2 at, float t, float seed) {
  float n = threads(at, vec2(0.0, 5.0 * t), seed);
  float narrow = 1.0 + 0.7 * t * max(at.y, 0.0);
  float away = length(vec2(at.x * narrow, at.y)) + mix(0.5, 1.5, min(2.0 * t, 1.0)) * (n - 0.5);
  float thick = (1.0 - smoothstep(0.2, 0.85, away)) * (1.0 - smoothstep(0.65, 0.88, length(at)));
  float heat = (0.35 + 0.65 * thick) * mix(1.5, 0.22, t * (2.2 - 1.2 * t));
  float smoky = smoothstep(0.42, 0.75, t + 0.5 * (n - 0.5));
  float end = effect(FX_FINE_FIRE) ? 1.0 : LOW_BLAZE_END;
  float cover = thick * mix(0.82, 0.5, smoky) * (1.0 - smoothstep(0.7, end, t));
  return vec4(mix(fireColour(heat), SOOT, smoky) * cover, cover);
}

vec3 shapedGlow(float d, vec3 colour, float fade) {
  float core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
  float ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
  float fill = (1.0 - d * d) * 0.35;
  return (vec3(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}

void main() {
  float d = abs(vLocal.x);
  bool disc = vRound == 1u || vRound == SHAPED || vRound == GLOW || vRound == BUBBLE || vRound == BLAZE || vRound == SHELL_GLOW || vRound == HALO;
  if (disc) d = length(vec2(vLocal.x, vLocal.y * 2.0 - 1.0));
  bool comet = vRound == COMET || vRound == STREAK;
  if (comet) d = cometDistance(vLocal, vColour.a);
  bool shell = vRound == SHELL;
  if (shell) d = 1.4 * length(vec2(vLocal.x, vLocal.y * (vLocal.y > 0.0 ? 1.8 : 1.0)));
  if (d > 1.0 && !shell) discard;
  float glow = (1.0 - d * d) * (comet || shell ? 1.0 : vColour.a);
  bool trail = vRound == SMOKE || vRound == BUBBLE || vRound == GLOW || vRound == SHELL_GLOW || vRound == HALO || vRound == STREAK;
  if (classMode()) {
    if (glow < 0.25 || trail) discard;
    fragColour = vec4(float(vClass) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
#ifdef LOOKS
  if (lookRound(d)) return;
#endif
  if (vRound == LIGHTNING) {
    fragColour = vec4(lightningColour(vLocal, vColour), 0.0);
    return;
  }
  if (vRound == COMET) {
    fragColour = cometColour(d, vColour.rgb);
    return;
  }
  if (shell) {
    fragColour = shellColour(vLocal, vColour, vPlace);
    return;
  }
  if (vRound == SHELL_GLOW) {
    fragColour = vec4(vColour.rgb * (1.0 - d) * (1.0 - d), 0.0);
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
  if (vRound == BLAZE) {
    fragColour = blazeColour(0.88 * (vLocal * vec2(1.0, 2.0) - vec2(0.0, 1.0)), vColour.x, vColour.y);
    return;
  }
  // premultiplied, alpha 0: added to what is behind (blended one, one-minus-src-alpha)
  if (vRound == SHAPED) {
    fragColour = vec4(shapedGlow(d, vColour.rgb, vColour.a), 0.0);
    return;
  }
  if (vRound == WAKE) {
    fragColour = vec4(wakeGlow(vLocal, vColour.x) * vColour.y, 0.0);
    return;
  }
  if (vRound == FLAME) {
    fragColour = vec4(flameGlow(vLocal), 0.0);
    return;
  }
  fragColour = vec4(vColour.rgb * glow, 0.0);
}
