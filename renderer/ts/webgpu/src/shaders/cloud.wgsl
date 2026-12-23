// Large explosions and launch clouds (clouds.ts works out each particle on
// the CPU: place, half width, premultiplied colour, shape). A particle is a
// square facing the camera, lying flat at its height or on the ground (vsGround); its shape stands in
// for one of BAR's particle textures (particle-systems.ts Shape): a factor on
// the colour and one on the alpha by distance from the middle, made uneven by
// a noise. Colours are BAR's colour maps times the texture, as the engine's
// (premultiplied: rgb added, alpha hides what is behind).
#include "include/frame.wgsl"
#include "include/noise.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"
#include "include/edge-at.wgsl"
#include "include/nearer.wgsl"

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
  @location(4) world: vec3f,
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
  let toEye = normalize(frame.eye.xyz - p.position);
  var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
  right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
  let up = cross(toEye, right);
  let above = p.position.y - groundAt(p.position.x, p.position.z);
  var out: Out;
  if ((p.shape & SHAPE_FLAT) != 0u) {
    out.world = p.position + vec3f(sx, 0.0, sy) * p.size;
    out.position = frame.viewProjection * vec4f(out.world, 1.0);
  } else {
    out.world = p.position + (right * sx + up * sy) * p.size;
    out.position = clipNearer(out.world, clearOfGround(sy, p.size, above, toEye.y));
  }
  out.colour = p.colour;
  out.local = vec2f(sx, sy);
  out.shape = p.shape;
  out.seed = p.seed;
  return out;
}

// A particle on the ground (vsGround): a grid of GROUND_CELLS x GROUND_CELLS
// cells (a small one: SMALL_GROUND_CELLS) over its square, each corner at the ground's height there, so that it
// follows slopes; nearer by a part of a cell, for the ground between the corners
// (no more, or it would cover the units standing in it). On ground much higher or lower
// than under its middle it fades out: the engine draws its ground flashes without a depth test, on
// what is close behind them. A flat one (SHAPE_FLAT) is as high over all of the
// ground as over that under its middle.
const GROUND_CELLS = u32(SCENE_GROUND_CELLS);
const SMALL_GROUND_CELLS = u32(SCENE_SMALL_GROUND_CELLS);
const GROUND_LIFT = 2.0; // elmos above the ground
const GROUND_NEARER = 0.35; // cells nearer to the eye
const CLIMB = 0.08;       // half widths the ground may rise or fall before it fades out,
const CLIMB_LEAST = 20.0; // and some elmos besides

@vertex fn vsGround(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = particles[instance];
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
  let cells = select(GROUND_CELLS, SMALL_GROUND_CELLS, p.size <= f32(SCENE_SMALL_ON_GROUND));
  let k = index / 6u;
  let c = corners[index % 6u] + vec2u(k % cells, k / cells);
  let local = vec2f(c) / f32(cells) * 2.0 - 1.0;
  let x = p.position.x + local.x * p.size;
  let z = p.position.z + local.y * p.size;
  let ground = groundAt(x, z) + GROUND_LIFT;
  let climb = CLIMB_LEAST + CLIMB * p.size;
  let middle = groundAt(p.position.x, p.position.z) + GROUND_LIFT;
  let above = select(0.0, max(p.position.y - middle, 0.0), (p.shape & SHAPE_FLAT) != 0u);
  var out: Out;
  out.world = vec3f(x, ground + above, z);
  out.position = clipNearer(out.world, GROUND_NEARER * p.size * 2.0 / f32(cells));
  out.colour = p.colour * (1.0 - smoothstep(climb, 2.0 * climb, abs(ground - middle)));
  out.local = local;
  out.shape = p.shape & 0xffu;
  out.seed = p.seed;
  return out;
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

// A flat particle fades out where higher ground comes through it, as the engine's particles do.
const FLAT_SOFT = 100.0; // elmos over the ground from which it is whole

fn overGround(world: vec3f) -> f32 {
  let place = mirroredOnMap(world.xz);
  return smoothstep(0.0, FLAT_SOFT, world.y - groundAt(place.x, place.y));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let r = length(in.local);
  if (r >= 1.0) { discard; }
  let shape = in.shape & 0xffu;
  var n = 0.5; // the smooth shapes (glow, flash, flare, ring) need no noise
  if (uneven(shape)) { n = noise(in.local * 2.5 + in.seed * 97.0) * 0.6 + noise(in.local * 5.0 + in.seed * 41.0) * 0.4; }
  var t = texel(shape, r, n);
  if ((in.shape & SHAPE_FLAT) != 0u) { t *= overGround(in.world); }
  let a = in.colour.a * t.y;
  if (a <= 0.002 && max(in.colour.r, in.colour.g) * t.x <= 0.002) { discard; }
  if (frame.mode.x == 1u) {
    if (t.y < 0.25 || shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_SOFT) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  return vec4f(in.colour.rgb * t.x, a);
}
