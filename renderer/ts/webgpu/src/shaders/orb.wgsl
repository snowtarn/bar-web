// The glowing orbs in fusion reactors, junos and shield generators (scene's orbs.ts), as BAR's Orb
// Effects GL4 widget draws them (gfx_orb_effects_gl4.lua): a ball with lightning running over it, its
// colour between one at the rim and one in the middle, brighter there and wilder the more its unit is
// damaged. The numbers are the widget's, but damage adds less light, or pale teams' orbs were white.
#include "include/frame.wgsl"

// orbs.ts ORB_FLOATS
struct Orb {
  centre: vec3f,
  radius: f32,
  rim: vec3f,
  damage: f32, // 0..1, or minus the solar panel opening
  heart: vec3f,
  phase: f32, // 0..1, apart for each orb
}
@group(0) @binding(1) var<storage, read> orbs: array<Orb>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) out: vec3f,   // from the ball's middle
  @location(1) toEye: vec3f,
  @location(2) @interpolate(flat) rim: vec3f,
  @location(3) @interpolate(flat) heart: vec3f,
  @location(4) @interpolate(flat) state: vec3f, // damage, seconds, the seed of its noise
}

const PI = 3.14159265;

// The part of the ball that faces the camera: SCENE_ORB_RINGS rings of SCENE_ORB_SIDES quads around
// the point nearest to it.
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let orb = orbs[instance];
  let c = index % 6u;
  let cell = index / 6u;
  let side = f32(cell % u32(SCENE_ORB_SIDES)) + select(0.0, 1.0, c == 2u || c == 4u || c == 5u);
  let ring = f32(cell / u32(SCENE_ORB_SIDES)) + select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
  let seconds = (frame.waterFresnel.z / 30.0) % 1024.0;
  let radius = orb.radius * 0.99 + sin(seconds) - 1.0;
  let eye = frame.eye.xyz - orb.centre;
  let away = max(length(eye), radius);
  let ahead = eye / away;
  let right = normalize(cross(vec3f(0.0, 1.0, 1e-3), ahead));
  let up = cross(ahead, right);
  let turn = side / SCENE_ORB_SIDES * 2.0 * PI;
  let tilt = ring / SCENE_ORB_RINGS * acos(radius / away);
  var out: Out;
  out.out = ahead * cos(tilt) + (right * cos(turn) + up * sin(turn)) * sin(tilt);
  let world = orb.centre + out.out * radius;
  out.position = frame.viewProjection * vec4f(world, 1.0);
  out.toEye = frame.eye.xyz - world;
  out.rim = orb.rim;
  out.heart = orb.heart;
  out.state = vec3f(orb.damage, seconds + orb.phase * 120.0, orb.phase * 5.2);
  return out;
}

fn cell(p: vec2f, seed: f32) -> f32 {
  var q = fract(vec3f(p, seed) * 44.38975);
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}

fn noise(p: vec2f, seed: f32) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let low = mix(cell(i, seed), cell(i + vec2f(1.0, 0.0), seed), u.x);
  let high = mix(cell(i + vec2f(0.0, 1.0), seed), cell(i + vec2f(1.0, 1.0), seed), u.x);
  return mix(low, high, u.y);
}

// Four octaves; without FX_UNIT_STATE_NOISE (the low preset) two, and the others' mean.
fn cloud(p: vec2f, seed: f32) -> f32 {
  let coarse = 0.64 * noise(p, seed) + 0.512 * noise(p * 1.8, seed);
  if (!effect(FX_UNIT_STATE_NOISE)) { return coarse + 0.3686; }
  return coarse + 0.4096 * noise(p * 3.24, seed) + 0.32768 * noise(p * 5.832, seed);
}

// How bright the lightning is at `around` the ball (0..1) and `height` (0..1).
fn arcs(around: f32, height: f32, state: vec3f) -> f32 {
  let time = state.y;
  let seed = state.z;
  let half = 1.0 - abs(fract(around) * 2.0 - 1.0); // there and back, so that it has no seam
  let bend = vec2f(half, height) * 3.0 + vec2f(time * 0.3, time * 0.17);
  let at = vec2f(half + cloud(bend, seed) * 0.04, height + cloud(bend + vec2f(7.3, 3.1), seed) * 0.03) * 2.0 - 1.0;
  let strength = 0.06 + 0.18 * state.x;
  let count = select(2, 4, effect(FX_UNIT_STATE_NOISE)); // on either side
  var light = 0.1;
  for (var k = -count; k <= count; k++) {
    let x = at.x - 0.16 * f32(k);
    let y = at.y + 2.0 * f32(k);
    light += abs(strength / (x + 3.0 * cloud(vec2f(x + time, y + 0.3 * time), seed) - 1.9));
  }
  return light;
}

// `n` as a place on the globe: around and up, 0..1.
fn globe(n: vec3f) -> vec2f {
  return vec2f(atan2(n.z, n.x) / (2.0 * PI) + 0.5, 1.0 - acos(clamp(n.y, -1.0, 1.0)) / PI);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0); }
  let n = normalize(in.out);
  let time = in.state.y;
  let facing = clamp(dot(n, normalize(in.toEye)), 0.0, 1.0);
  // The exposed solar fan has a soft team-coloured glow, without the reactor arcs.
  if (in.state.x < 0.0) {
    let light = -in.state.x * pow(facing, 4.0);
    return vec4f((in.rim + vec3f(0.25)) * light, 0.0);
  }
  let base = mix(in.rim, in.heart, facing);
  let spin = vec2f(cos(time * 0.5), sin(time * 0.5));
  let turned = vec3f(n.x * spin.x + n.z * spin.y, n.y, n.z * spin.x - n.x * spin.y);
  let pole = smoothstep(0.45, 0.85, abs(n.y));
  var light = 0.0;
  // near the poles the globe laid on its side, whose poles are elsewhere
  if (pole < 1.0) { let at = globe(turned); light += arcs(at.x, at.y, in.state) * (1.0 - pole); }
  if (pole > 0.0) { let at = globe(vec3f(turned.x, -turned.z, turned.y)); light += arcs(at.x, at.y, in.state) * pole; }
  let peak = clamp(light, 0.0, 3.0) / 3.0;
  var colour = base * light * mix(vec3f(1.0), mix(base, vec3f(1.0), 0.35) / (base + 0.001), peak);
  colour += base * (pow(1.0 - facing, 2.5) * 0.8 + facing * facing * 0.6);
  colour *= 1.2 * (1.0 + 0.08 * sin(time * 2.3) + 0.05 * sin(time * 5.7));
  let alpha = min(length(colour), 1.0);
  return vec4f(min(colour, vec3f(1.0)) * alpha, alpha);
}
