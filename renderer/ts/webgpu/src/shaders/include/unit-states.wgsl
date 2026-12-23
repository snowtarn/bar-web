// Paralysed and cloaked units, as BAR draws them. Without FX_UNIT_STATE_NOISE (the low preset) both are a
// plain tint and rim.

// The simulation time drawn, in frames.
fn frameTime() -> f32 { return frame.waterFresnel.z; }

// 4D simplex noise by Ian McEwan, Ashima Arts, as BAR's paralyse effect has it.
fn permute4(x: vec4f) -> vec4f { return ((x * 34.0 + 1.0) * x) % vec4f(289.0); }
fn permute1(x: f32) -> f32 { return ((x * 34.0 + 1.0) * x) % 289.0; }

fn gradient4(j: f32, ip: vec3f) -> vec4f {
  let p = floor(fract(vec3f(j) * ip) * 7.0) * ip.z - 1.0;
  let w = 1.5 - dot(abs(p), vec3f(1.0));
  let below = select(vec3f(0.0), vec3f(1.0), p < vec3f(0.0));
  return vec4f(p + (below * 2.0 - 1.0) * select(0.0, 1.0, w < 0.0), w);
}

fn simplex4(v: vec4f) -> f32 {
  const SKEW = 0.309016994374947451;  // (sqrt(5) - 1) / 4
  const UNSKEW = 0.138196601125010504; // (5 - sqrt(5)) / 20
  let cell = floor(v + dot(v, vec4f(SKEW)));
  let x0 = v - cell + dot(cell, vec4f(UNSKEW));
  let isX = step(x0.yzw, x0.xxx);
  let isYZ = step(x0.zww, x0.yyz);
  let rank = vec4f(
    isX.x + isX.y + isX.z,
    1.0 - isX.x + isYZ.x + isYZ.y,
    1.0 - isX.y + 1.0 - isYZ.x + isYZ.z,
    1.0 - isX.z + 1.0 - isYZ.y + 1.0 - isYZ.z,
  );
  let i3 = clamp(rank, vec4f(0.0), vec4f(1.0));
  let i2 = clamp(rank - 1.0, vec4f(0.0), vec4f(1.0));
  let i1 = clamp(rank - 2.0, vec4f(0.0), vec4f(1.0));
  let x1 = x0 - i1 + UNSKEW;
  let x2 = x0 - i2 + 2.0 * UNSKEW;
  let x3 = x0 - i3 + 3.0 * UNSKEW;
  let x4 = x0 - 1.0 + 4.0 * UNSKEW;
  let i = cell - 289.0 * floor(cell / 289.0);
  let j0 = permute1(permute1(permute1(permute1(i.w) + i.z) + i.y) + i.x);
  var j1 = permute4(i.w + vec4f(i1.w, i2.w, i3.w, 1.0));
  j1 = permute4(j1 + i.z + vec4f(i1.z, i2.z, i3.z, 1.0));
  j1 = permute4(j1 + i.y + vec4f(i1.y, i2.y, i3.y, 1.0));
  j1 = permute4(j1 + i.x + vec4f(i1.x, i2.x, i3.x, 1.0));
  let ip = vec3f(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0);
  let p0 = normalize(gradient4(j0, ip));
  let p1 = normalize(gradient4(j1.x, ip));
  let p2 = normalize(gradient4(j1.y, ip));
  let p3 = normalize(gradient4(j1.z, ip));
  let p4 = normalize(gradient4(j1.w, ip));
  var m0 = max(0.6 - vec3f(dot(x0, x0), dot(x1, x1), dot(x2, x2)), vec3f(0.0));
  var m1 = max(0.6 - vec2f(dot(x3, x3), dot(x4, x4)), vec2f(0.0));
  m0 = m0 * m0;
  m1 = m1 * m1;
  return 49.0 * (dot(m0 * m0, vec3f(dot(p0, x0), dot(p1, x1), dot(p2, x2)))
    + dot(m1 * m1, vec2f(dot(p3, x3), dot(p4, x4))));
}

// The lightning of BAR's paralyse effect (gfx_paralyze_effect.lua) at place p in the model: how
// much of a bolt is there, 0 to 1.
fn lightning(p: vec3f, scale: f32, speed: f32, width: f32, sharpness: f32) -> f32 {
  let at = scale * 0.025 * vec4f(p, frameTime() * speed);
  let noise = 0.45 * simplex4(at * 2.5) + 0.2025 * simplex4(at * 6.25)
    + 0.091125 * simplex4(at * 15.625) + 0.04100625 * simplex4(at * 39.0625);
  return pow(clamp(1.0 - abs(noise) * width, 0.0, 1.0), sharpness);
}

// A unit's colour under the lightning of its paralysis (a share of its health; stunned from 1).
const STUNNED_TINT = vec4f(0.49, 0.43, 0.94, 0.35);
fn paralysed(colour: vec3f, p: vec3f, paralysis: f32) -> vec3f {
  let level = paralysis * paralysis;
  let stunned = level >= 0.9999;
  if (!effect(FX_UNIT_STATE_NOISE)) {
    let pulse = 0.4 + 0.1 * sin(frameTime() * 0.3);
    return mix(colour, STUNNED_TINT.rgb, select(0.25 * level, pulse, stunned));
  }
  if (!stunned) {
    let bolt = lightning(p, 0.15, 0.14, 3.95, 12.8);
    let bolts = mix(vec3f(0.1, 0.1, 0.5), vec3f(0.9), bolt);
    return mix(colour, bolts, min(1.0, bolt * level * 1.4));
  }
  let bolt = lightning(p, 0.31, 0.95, 3.8, 4.8);
  let over = max(STUNNED_TINT, vec4f(mix(vec3f(0.1, 0.1, 1.0), vec3f(1.0), bolt), bolt));
  return mix(colour, over.rgb, over.a);
}

// A cloaked unit (cus_gl4.frag.glsl, "CLOAK EFFECTS"): half see-through, two lines wandering over
// it, its rim in its team's colour. BAR takes the lines from a noise texture of about this
// wavelength (some 10 elmos).
fn cloaked(colour: vec3f, team: vec3f, p: vec3f, nDotV: f32, cloak: f32) -> vec4f {
  var lines = 0.0;
  if (effect(FX_UNIT_STATE_NOISE)) {
    let noise = simplex4(vec4f(p * 0.1, 0.0)) * 0.5 + 0.5;
    let sweep = fract(frameTime() * 0.005 + vec2f(0.0, 0.5));
    let near = clamp(1.0 - 20.0 * abs(noise - sweep), vec2f(0.0), vec2f(1.0));
    lines = near.x + near.y;
  }
  let rim = (1.0 - nDotV) * (1.0 - nDotV);
  return vec4f(mix(colour + 0.85 * lines * cloak, team * 3.0, rim * cloak), 1.0 - 0.49 * cloak);
}
