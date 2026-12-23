// The fires (fires.ts lays the particles), as BAR's gadgets gfx_fire_gl4.lua
// and, behind flying pieces, gfx_fire_smoke_gl4.lua draw them: a particle is a square facing the camera,
// its place, size and opacity worked out here from its age. Flames and smoke
// stand in for BAR's textures; colours are premultiplied (rgb added, alpha
// hides what is behind).
#include "include/frame.wgsl"
#include "include/noise.wgsl"

// tree-fires.ts FIRE_FLOATS
struct Particle {
  position: vec3f,
  born: f32,
  velocity: vec3f,
  life: f32,
  size: f32,
  kind: f32,
  seed: f32,
  fogged: f32, // 1: drawn only where the shown team sees
  colour: vec4f,
}
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> viewGrid: array<u32>;
#include "include/view-grid.wgsl"

struct Out {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) colour: vec4f,
  @location(1) local: vec2f,
  @location(2) @interpolate(flat) look: vec3f, // kind, seed, age share
}

const SMOKE = 0.0;
const FLAME = 1.0;
const EMBER = 2.0;
const TRAIL = 3.0; // and above: behind a flying piece, its smoke then its flame
// How far from its middle the flame texture has anything: only that much is drawn.
const FLAME_REACH = 0.45;

// Where the particle is `age` frames after it was made: slowed by drag, borne up, swaying.
fn placeAt(p: Particle, age: f32, t: f32) -> vec3f {
  var at = p.position + p.velocity * (1.0 - exp(-0.1 * age)) * 10.0;
  var sway = 3.5 * t;
  var pace = 0.11;
  if (p.kind == FLAME) { at.y += 8.5 * t * t; sway = mix(0.5, 2.5, t); }
  else if (p.kind == SMOKE) { at.y += 0.02 * age * age; }
  else if (p.kind >= TRAIL) { at.y += 0.004 * age * age; }
  else { at.y += 0.004 * age * age; sway = 1.6; pace = 0.3; }
  let phase = p.seed * 6.283185;
  return at + sway * vec3f(
    sin(age * pace + phase * 2.7),
    0.35 * sin(age * pace * 0.65 + phase * 1.7),
    cos(age * pace * 0.85 + phase * 3.8),
  );
}

fn sizeAt(p: Particle, t: f32) -> f32 {
  if (p.kind == EMBER) { return p.size * (1.0 - 0.45 * t); }
  if (p.kind > TRAIL) { return p.size * FLAME_REACH; }
  if (p.kind == TRAIL) { return p.size * (1.0 + 1.05 * t * (1.0 + t)) + 0.11 * t * p.life; }
  let size = p.size * (1.0 + 4.0 * t * (1.0 + 0.6 * t));
  return select(size, size * FLAME_REACH, p.kind == FLAME);
}

fn alphaAt(p: Particle, age: f32, t: f32) -> f32 {
  if (p.kind >= TRAIL) { return p.colour.a * (1.0 - smoothstep(0.0, 1.0, t)); }
  let a = p.colour.a * min(t * 8.0, 1.0) * (1.0 - smoothstep(0.6, 1.0, t));
  if (p.kind != EMBER) { return a; }
  return a * (0.55 + 0.45 * sin(age * 0.9 + p.seed * 31.4159));
}

// A flame behind a flying piece goes from yellow over orange to a dark red.
fn colourAt(p: Particle, t: f32) -> vec3f {
  if (p.kind <= TRAIL) { return p.colour.rgb; }
  let cooled = min(t * 4.0, 1.0);
  return p.colour.rgb * (1.0 - t) * (1.0 - t) * mix(vec3f(1.0), vec3f(1.0, 0.5, 0.6), cooled);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = particles[instance];
  let age = frame.shots.x - p.born;
  var out: Out;
  out.position = vec4f(0.0, 0.0, -1.0, 1.0); // outside the clip volume
  if (age < 0.0 || age >= p.life) { return out; }
  if (p.fogged == 1.0 && !inSight(p.position)) { return out; }
  let t = age / p.life;
  let at = placeAt(p, age, t);
  let sx = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
  let sy = select(-1.0, 1.0, index == 1u || index == 2u || index == 4u);
  let toEye = normalize(frame.eye.xyz - at);
  var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
  right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
  let up = cross(toEye, right);
  let turn = fract(p.seed * 61.7) * 6.283185 + age * (p.seed - 0.5) * 0.016;
  let c = cos(turn);
  let s = sin(turn);
  let off = right * (sx * c - sy * s) + up * (sx * s + sy * c);
  out.position = frame.viewProjection * vec4f(at + off * sizeAt(p, t), 1.0);
  out.colour = vec4f(colourAt(p, t), alphaAt(p, age, t));
  out.local = vec2f(sx, sy);
  out.look = vec3f(select(p.kind, p.kind - TRAIL, p.kind >= TRAIL), p.seed, t);
  return out;
}

// BAR's flame texture: a ragged ball of bright curling threads, half see-through.
// The six runs of its animation that a particle can show go from a wisp to a
// full ball and back; which one goes by the seed. Returns brightness and opacity.
fn flame(local: vec2f, seed: f32, t: f32) -> vec2f {
  let stage = floor(seed * 6.0) + t;
  let grown = smoothstep(0.0, 1.0, stage) * (1.0 - smoothstep(4.0, 5.6, stage));
  let place = local * 2.2 + seed * 97.0 + t;
  let billow = noise(place);
  let ragged = length(local) + 0.9 * (billow - 0.5);
  let ball = 1.0 - smoothstep(0.3 * grown, 0.15 + 0.5 * grown, ragged);
  let thread = 1.0 - abs(2.0 * noise(place * 2.8 + 1.6 * billow) - 1.0);
  let bright = thread * thread;
  return vec2f(0.35 + 0.45 * bright, ball * (0.3 + 0.35 * bright));
}

// BAR's smoke texture: a mottled ball, half opaque at its middle.
fn smoke(local: vec2f, seed: f32) -> f32 {
  let r = length(local);
  let mottle = noise(local * 3.0 + seed * 97.0);
  return 0.47 * (1.0 - smoothstep(0.35, 0.95, r)) * (0.5 + mottle);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let kind = in.look.x;
  var colour = in.colour.rgb;
  var a = in.colour.a;
  if (kind == EMBER) {
    let r2 = dot(in.local, in.local);
    let core = exp(-4.0 * r2);
    colour = mix(colour, vec3f(1.0, 0.95, 0.7), core * 0.5);
    a *= core + 0.4 * exp(-1.6 * r2);
  } else if (kind == FLAME) {
    let texel = flame(in.local, in.look.y, in.look.z);
    a *= texel.y;
    colour *= texel.x * vec3f(1.0, 0.93, 0.79) + 0.6 * texel.x * texel.x;
  } else {
    a *= smoke(in.local, in.look.y);
    colour *= 0.56;
  }
  if (a < 0.004) { discard; }
  if (frame.mode.x == 1u) {
    if (kind == SMOKE || a < 0.25) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  return vec4f(colour * a, a);
}
