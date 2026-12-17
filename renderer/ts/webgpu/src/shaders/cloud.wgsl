// Large explosions and launch clouds (clouds.ts works out each particle on
// the CPU: place, half width, premultiplied colour, shape). A particle is a
// square facing the camera, or lying flat on the ground; its shape stands in
// for one of BAR's particle textures (particle-systems.ts Shape): a factor on
// the colour and one on the alpha by distance from the middle, made uneven by
// a noise. Colours are BAR's colour maps times the texture, as the engine's
// (premultiplied: rgb added, alpha hides what is behind).
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

// particle-systems.ts PARTICLE_FLOATS
struct Particle {
  position: vec3f,
  size: f32,
  colour: vec4f,
  shape: u32,
  seed: f32,
  unused: vec2f,
}
@group(0) @binding(2) var<storage, read> particles: array<Particle>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
  @location(1) local: vec2f,
  @location(2) @interpolate(flat) shape: u32,
  @location(3) @interpolate(flat) seed: f32,
}

const SHAPE_SMOKE = 0u;
const SHAPE_PUFF = 1u;
const SHAPE_FIRE = 2u;
const SHAPE_GLOW = 3u;
const SHAPE_FLASH = 4u;
const SHAPE_SOFT = 5u;
const SHAPE_FLARE = 6u;
const SHAPE_RING = 7u;
const SHAPE_FLAT = 0x100u;

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = particles[instance];
  let c = index % 6u;
  let sx = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let sy = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
  var right = vec3f(1.0, 0.0, 0.0);
  var up = vec3f(0.0, 0.0, 1.0);
  if ((p.shape & SHAPE_FLAT) == 0u) {
    let toEye = normalize(frame.eye.xyz - p.position);
    right = cross(vec3f(0.0, 1.0, 0.0), toEye);
    right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
    up = cross(toEye, right);
  }
  var out: Out;
  out.position = frame.viewProjection * vec4f(p.position + (right * sx + up * sy) * p.size, 1.0);
  out.colour = p.colour;
  out.local = vec2f(sx, sy);
  out.shape = p.shape & 0xffu;
  out.seed = p.seed;
  return out;
}

// A particle on the ground (vsGround): a grid of GROUND_CELLS x GROUND_CELLS
// cells over its square, each corner at the ground's height there, so that it
// follows slopes and drops off cliffs as the engine's ground flashes do.
const GROUND_CELLS = u32(SCENE_GROUND_CELLS);
const GROUND_LIFT = 2.0; // elmos above the ground

@vertex fn vsGround(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = particles[instance];
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
  let k = index / 6u;
  let c = corners[index % 6u] + vec2u(k % GROUND_CELLS, k / GROUND_CELLS);
  let local = vec2f(c) / f32(GROUND_CELLS) * 2.0 - 1.0;
  let x = p.position.x + local.x * p.size;
  let z = p.position.z + local.y * p.size;
  var out: Out;
  out.position = frame.viewProjection * vec4f(x, groundAt(x, z) + GROUND_LIFT, z, 1.0);
  out.colour = p.colour;
  out.local = local;
  out.shape = p.shape & 0xffu;
  out.seed = p.seed;
  return out;
}

fn cell(i: vec2f) -> f32 {
  return fract(sin(dot(i, vec2f(127.1, 311.7))) * 43758.5453);
}

// Smooth value noise, about 0..1.
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(cell(i), cell(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(cell(i + vec2f(0.0, 1.0)), cell(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}

// What a particle's texture gives at distance r from its middle (0..1, n a
// noise about 0..1): a factor on its colour (x) and on its alpha (y).
// The shapes whose textures are uneven (smoke, puffs, fire): they take a noise.
fn uneven(shape: u32) -> bool {
  return shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_FIRE || shape == SHAPE_SOFT;
}

fn texel(shape: u32, r: f32, n: f32) -> vec2f {
  let uneven = 0.6 + 0.8 * n;
  switch shape {
    case SHAPE_SMOKE: { let a = (1.0 - smoothstep(0.35, 1.0, r)) * uneven; return vec2f(0.3 * a, a); }
    case SHAPE_PUFF: { let a = 0.6 * (1.0 - smoothstep(0.0, 0.45, r)) * uneven; return vec2f(a, a); }
    case SHAPE_FIRE: { return vec2f(0.95 * (1.0 - smoothstep(0.1, 0.75, r)) * uneven, 1.0 - smoothstep(0.55, 1.0, r)); }
    case SHAPE_GLOW: { return vec2f(0.85 * exp(-3.2 * r), 1.0 - smoothstep(0.7, 1.0, r)); }
    case SHAPE_FLASH: { return vec2f(1.0 - smoothstep(0.35, 0.92, r), 1.0); }
    case SHAPE_FLARE: { return vec2f(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r) / 0.8); }
    case SHAPE_SOFT: { return vec2f(0.55 * (1.0 - smoothstep(0.1, 0.75, r)), 0.95 * (1.0 - smoothstep(0.3, 0.8, r)) * uneven); }
    default: { let e = smoothstep(0.75, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r)); return vec2f(e, e); }
  }
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let r = length(in.local);
  if (r >= 1.0) { discard; }
  var n = 0.5; // the smooth shapes (glow, flash, flare, ring) need no noise
  if (uneven(in.shape)) { n = noise(in.local * 2.5 + in.seed * 97.0) * 0.6 + noise(in.local * 5.0 + in.seed * 41.0) * 0.4; }
  let t = texel(in.shape, r, n);
  let a = in.colour.a * t.y;
  if (a <= 0.002 && max(in.colour.r, in.colour.g) * t.x <= 0.002) { discard; }
  if (frame.mode.x == 1u) {
    if (t.y < 0.25 || in.shape == SHAPE_SMOKE || in.shape == SHAPE_PUFF || in.shape == SHAPE_SOFT) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  return vec4f(in.colour.rgb * t.x, a);
}
