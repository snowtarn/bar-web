// Paralysed and cloaked units, as BAR draws them. Without FX_UNIT_STATE_NOISE (the low preset) both are a
// plain tint and rim (webgpu's include/unit-states.wgsl).

// The simulation time drawn, in frames.
float frameTime() { return frame.waterFresnel.z; }

// 4D simplex noise by Ian McEwan, Ashima Arts, as BAR's paralyse effect has it.
vec4 permute4(vec4 x) { return mod((x * 34.0 + 1.0) * x, 289.0); }
float permute1(float x) { return mod((x * 34.0 + 1.0) * x, 289.0); }

vec4 gradient4(float j, vec3 ip) {
  vec3 p = floor(fract(vec3(j) * ip) * 7.0) * ip.z - 1.0;
  float w = 1.5 - dot(abs(p), vec3(1.0));
  vec3 below = vec3(lessThan(p, vec3(0.0)));
  return vec4(p + (below * 2.0 - 1.0) * (w < 0.0 ? 1.0 : 0.0), w);
}

float simplex4(vec4 v) {
  const float SKEW = 0.309016994374947451;  // (sqrt(5) - 1) / 4
  const float UNSKEW = 0.138196601125010504; // (5 - sqrt(5)) / 20
  vec4 cell = floor(v + dot(v, vec4(SKEW)));
  vec4 x0 = v - cell + dot(cell, vec4(UNSKEW));
  vec3 isX = step(x0.yzw, x0.xxx);
  vec3 isYZ = step(x0.zww, x0.yyz);
  vec4 rank = vec4(
    isX.x + isX.y + isX.z,
    1.0 - isX.x + isYZ.x + isYZ.y,
    1.0 - isX.y + 1.0 - isYZ.x + isYZ.z,
    1.0 - isX.z + 1.0 - isYZ.y + 1.0 - isYZ.z
  );
  vec4 i3 = clamp(rank, vec4(0.0), vec4(1.0));
  vec4 i2 = clamp(rank - 1.0, vec4(0.0), vec4(1.0));
  vec4 i1 = clamp(rank - 2.0, vec4(0.0), vec4(1.0));
  vec4 x1 = x0 - i1 + UNSKEW;
  vec4 x2 = x0 - i2 + 2.0 * UNSKEW;
  vec4 x3 = x0 - i3 + 3.0 * UNSKEW;
  vec4 x4 = x0 - 1.0 + 4.0 * UNSKEW;
  vec4 i = cell - 289.0 * floor(cell / 289.0);
  float j0 = permute1(permute1(permute1(permute1(i.w) + i.z) + i.y) + i.x);
  vec4 j1 = permute4(i.w + vec4(i1.w, i2.w, i3.w, 1.0));
  j1 = permute4(j1 + i.z + vec4(i1.z, i2.z, i3.z, 1.0));
  j1 = permute4(j1 + i.y + vec4(i1.y, i2.y, i3.y, 1.0));
  j1 = permute4(j1 + i.x + vec4(i1.x, i2.x, i3.x, 1.0));
  vec3 ip = vec3(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0);
  vec4 p0 = normalize(gradient4(j0, ip));
  vec4 p1 = normalize(gradient4(j1.x, ip));
  vec4 p2 = normalize(gradient4(j1.y, ip));
  vec4 p3 = normalize(gradient4(j1.z, ip));
  vec4 p4 = normalize(gradient4(j1.w, ip));
  vec3 m0 = max(0.6 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), vec3(0.0));
  vec2 m1 = max(0.6 - vec2(dot(x3, x3), dot(x4, x4)), vec2(0.0));
  m0 = m0 * m0;
  m1 = m1 * m1;
  return 49.0 * (dot(m0 * m0, vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2)))
    + dot(m1 * m1, vec2(dot(p3, x3), dot(p4, x4))));
}

// The lightning of BAR's paralyse effect (gfx_paralyze_effect.lua) at place p in the model: how
// much of a bolt is there, 0 to 1.
float lightning(vec3 p, float scale, float speed, float width, float sharpness) {
  vec4 at = scale * 0.025 * vec4(p, frameTime() * speed);
  float noise = 0.45 * simplex4(at * 2.5) + 0.2025 * simplex4(at * 6.25)
    + 0.091125 * simplex4(at * 15.625) + 0.04100625 * simplex4(at * 39.0625);
  return pow(clamp(1.0 - abs(noise) * width, 0.0, 1.0), sharpness);
}

// A unit's colour under the lightning of its paralysis (a share of its health; stunned from 1).
const vec4 STUNNED_TINT = vec4(0.49, 0.43, 0.94, 0.35);
vec3 paralysed(vec3 colour, vec3 p, float paralysis) {
  float level = paralysis * paralysis;
  bool stunned = level >= 0.9999;
  if (!effect(FX_UNIT_STATE_NOISE)) {
    float pulse = 0.4 + 0.1 * sin(frameTime() * 0.3);
    return mix(colour, STUNNED_TINT.rgb, stunned ? pulse : 0.25 * level);
  }
  if (!stunned) {
    float bolt = lightning(p, 0.15, 0.14, 3.95, 12.8);
    vec3 bolts = mix(vec3(0.1, 0.1, 0.5), vec3(0.9), bolt);
    return mix(colour, bolts, min(1.0, bolt * level * 1.4));
  }
  float bolt = lightning(p, 0.31, 0.95, 3.8, 4.8);
  vec4 over = max(STUNNED_TINT, vec4(mix(vec3(0.1, 0.1, 1.0), vec3(1.0), bolt), bolt));
  return mix(colour, over.rgb, over.a);
}

// A cloaked unit (cus_gl4.frag.glsl, "CLOAK EFFECTS"): half see-through, two lines wandering over
// it, its rim in its team's colour. BAR takes the lines from a noise texture of about this
// wavelength (some 10 elmos).
vec4 cloaked(vec3 colour, vec3 team, vec3 p, float nDotV, float cloak) {
  float lines = 0.0;
  if (effect(FX_UNIT_STATE_NOISE)) {
    float noise = simplex4(vec4(p * 0.1, 0.0)) * 0.5 + 0.5;
    vec2 sweep = fract(frameTime() * 0.005 + vec2(0.0, 0.5));
    vec2 near = clamp(1.0 - 20.0 * abs(noise - sweep), vec2(0.0), vec2(1.0));
    lines = near.x + near.y;
  }
  float rim = (1.0 - nDotV) * (1.0 - nDotV);
  return vec4(mix(colour + 0.85 * lines * cloak, team * 3.0, rim * cloak), 1.0 - 0.49 * cloak);
}
