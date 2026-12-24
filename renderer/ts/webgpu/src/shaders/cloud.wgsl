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
  streak: vec2f, // a spark's or a jet's: its streak's y and z (its x in seed)
}
@group(0) @binding(2) var<storage, read> particles: array<Particle>;
@group(0) @binding(3) var mapTexture: texture_2d<f32>;
@group(0) @binding(4) var mapSampler: sampler;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
  @location(1) local: vec2f,
  @location(2) @interpolate(flat) shape: u32,
  @location(3) @interpolate(flat) seed: f32,
  @location(4) world: vec3f,
  @location(5) @interpolate(flat) sun: vec3f, // towards the sun: across, up and towards the eye
  @location(6) @interpolate(flat) ground: vec3f, // the ground's own colour under it
}

const SHAPE_SMOKE = 0u;
const SHAPE_PUFF = 1u;
const SHAPE_FIRE = 2u;
const SHAPE_GLOW = 3u;
const SHAPE_FLASH = 4u;
const SHAPE_SOFT = 5u;
const SHAPE_FLARE = 6u;
const SHAPE_RING = 7u;
const SHAPE_SPARK = 8u;
const SHAPE_BILLOW = 9u;
const SHAPE_DUST = 10u;
const SHAPE_EARTH = 11u;
const SHAPE_JET = 12u;
const SHAPE_CLOD = 13u;
const SHAPE_CHIP = 14u;
const SHAPE_WAVE = 15u;
const SHAPE_FLAT = 0x100u;

// The map's picture at p, averaged over some way around it.
fn groundPicture(p: vec3f) -> vec3f {
  return textureSampleLevel(mapTexture, mapSampler, clamp(p.xz / mapSize(), vec2f(0.0), vec2f(1.0)), 2.0).rgb;
}

// Corner (sx, sy) of a spark: a ribbon along its streak, at least a pixel wide.
fn sparkCorner(p: Particle, sx: f32, sy: f32) -> vec3f {
  let streak = vec3f(p.seed, p.streak);
  let toEye = frame.eye.xyz - p.position;
  let across = cross(streak, toEye);
  let half = max(min(p.size, 1.4), 0.8 * length(toEye) / frame.viewport.w);
  let side = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-6);
  return p.position - streak * (0.5 - 0.5 * sy) + side * sx * half;
}

// Corner (sx, sy) of a jet: a ribbon from where it was thrown from (sy -1) to a little beyond its place.
fn jetCorner(p: Particle, sx: f32, sy: f32) -> vec3f {
  let way = vec3f(p.seed, p.streak) + vec3f(0.0, 0.1, 0.0);
  let across = cross(way, frame.eye.xyz - p.position);
  let side = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-6);
  let end = p.position + normalize(way) * p.size * 0.6;
  return end - (way + normalize(way) * p.size) * (0.5 - 0.5 * sy) + side * sx * p.size;
}

// Half the width of a lump of earth or metal: at least a pixel.
fn lumpSize(p: Particle) -> f32 {
  return max(p.size, 1.1 * distance(frame.eye.xyz, p.position) / frame.viewport.w);
}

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
  out.sun = vec3f(dot(frame.sun.xyz, right), dot(frame.sun.xyz, up), dot(frame.sun.xyz, toEye));
  out.ground = groundPicture(p.position);
  if (p.shape == SHAPE_SPARK) {
    out.world = sparkCorner(p, sx, sy);
    out.position = clipNearer(out.world, p.size);
  } else if (p.shape == SHAPE_JET) {
    out.world = jetCorner(p, sx, sy);
    out.position = clipNearer(out.world, p.size);
  } else if (p.shape == SHAPE_CLOD || p.shape == SHAPE_CHIP) {
    out.world = p.position + (right * sx + up * sy) * lumpSize(p);
    out.position = frame.viewProjection * vec4f(out.world, 1.0);
  } else if ((p.shape & SHAPE_FLAT) != 0u) {
    out.world = p.position + vec3f(sx, 0.0, sy) * p.size;
    out.position = frame.viewProjection * vec4f(out.world, 1.0);
  } else {
    out.world = p.position + (right * sx + up * sy) * p.size;
    out.position = clipNearer(out.world, clearOfGround(sy, p.size, above, toEye.y));
  }
  out.colour = p.colour;
  out.local = vec2f(sx, sy);
  out.shape = p.shape;
  out.seed = select(p.seed, p.colour.b, p.shape == SHAPE_JET);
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
  out.sun = frame.sun.xyz;
  out.ground = groundPicture(p.position);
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

const SMOKE_TONE = vec3f(0.2, 0.19, 0.185); // what burnt fuel's smoke gives back of the light
const DUST_TONE = 1.15; // dust in the air against the ground it is from

// How thick a lump of smoke is at `at` (its square's -1..1): a ball with cauliflower edges.
fn lump(at: vec2f, seed: f32) -> f32 {
  let coarse = noise(at * 1.7 + seed * 97.0);
  let fine = noise(at * 4.3 + seed * 41.0 + coarse);
  let ragged = length(at) + 0.75 * (coarse - 0.5) + 0.35 * (fine - 0.5);
  return 1.0 - smoothstep(0.15, 0.85, ragged);
}

// The light on it: as on a ball, uneven where its thickness changes.
fn lumpLight(at: vec2f, thick: f32, seed: f32, sun: vec3f) -> vec3f {
  let step = 0.12;
  let slope = vec2f(thick - lump(at + vec2f(step, 0.0), seed), thick - lump(at + vec2f(0.0, step), seed));
  let round = vec3f(at * 0.9 + slope * 1.6, sqrt(max(1.0 - dot(at, at), 0.0)) * 0.8 + 0.2);
  let facing = dot(normalize(round), sun) * 0.65 + 0.35;
  return frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(facing, 0.0) * 1.25;
}

const SOIL = vec3f(1.2, 0.97, 0.74); // what lies under the grass: its colour, at the ground's brightness

// Earth in the air: as bright against the ground as in.colour.r, as grey as in.colour.g.
fn earthTone(in: Out) -> vec3f {
  let brightness = dot(in.ground, vec3f(0.3, 0.5, 0.2));
  let soil = mix(in.ground, brightness * SOIL, 0.65);
  return mix(soil, vec3f(brightness * 0.5 + 0.3), in.colour.g) * in.colour.r;
}

fn earthColour(in: Out) -> vec4f {
  let thick = lump(in.local, in.seed);
  let a = in.colour.a * thick;
  return vec4f(earthTone(in) * lumpLight(in.local, thick, in.seed, in.sun) * a, a);
}

// A plume of dirt: narrow where it comes from, wide and torn into grains at its head.
fn jetColour(in: Out) -> vec4f {
  let along = in.local.y * 0.5 + 0.5;
  let clumps = noise(vec2f(in.local.x * 2.2, along * 6.0) + in.seed * 97.0);
  let grains = noise(vec2f(in.local.x * 7.0, along * 26.0) + in.seed * 41.0 + clumps);
  let width = mix(0.22, 1.0, along) * (1.0 - smoothstep(0.6, 1.0, along));
  let inside = width + 0.9 * (clumps - 0.5) + 0.9 * (grains - 0.5) * (0.4 + along) - abs(in.local.x);
  let edges = smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.85, abs(in.local.x));
  let a = in.colour.a * smoothstep(0.0, 0.2, inside) * edges * (0.65 + 0.35 * clumps);
  let facing = clamp(0.5 + 0.5 * in.local.x * in.sun.x + 1.3 * (grains - 0.5), 0.0, 1.4);
  let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
  return vec4f(earthTone(in) * light * a, a);
}

// A tumbling lump: a lozenge that turns with its age (in.colour.g), of earth or of metal.
fn tumbling(in: Out, shape: u32) -> vec4f {
  let turn = (in.seed + in.colour.g * (2.0 + 3.0 * in.seed)) * 6.283;
  let c = cos(turn);
  let s = sin(turn);
  let at = vec2f(c * in.local.x - s * in.local.y, s * in.local.x + c * in.local.y);
  let slim = select(1.2, 2.0, shape == SHAPE_CHIP);
  if (abs(at.x + 0.35 * at.y) + abs(at.y) * slim + 0.4 * max(at.x, 0.0) > 0.95) { discard; }
  let facing = 0.5 + 0.5 * sin(turn * 3.0 + in.seed * 40.0);
  let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
  if (shape == SHAPE_CLOD) { return vec4f(in.ground * SOIL * in.colour.r * light, 1.0); }
  let steel = vec3f(0.17, 0.175, 0.19) * light + frame.modelDiffuse.rgb * pow(facing, 24.0) * 0.4;
  return vec4f(mix(steel, vec3f(2.2, 1.0, 0.25), in.colour.r), 1.0);
}

// The ring of a shock wave: dust behind a sharp front, torn along its way.
fn waveColour(in: Out) -> vec4f {
  let r = length(in.local);
  let way = in.local / max(r, 0.01);
  let torn = noise(way * 3.5 + in.seed * 97.0) * 0.6 + noise(way * 11.0 + in.seed * 41.0) * 0.4;
  let front = 0.88 + 0.2 * (torn - 0.5);
  let ring = smoothstep(front - 0.2, front - 0.02, r) * (1.0 - smoothstep(front, front + 0.04, r));
  let a = in.colour.a * ring * smoothstep(0.2, 0.75, torn);
  let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * 0.9;
  return vec4f(earthTone(in) * light, 1.0) * min(a, 1.0);
}

fn sparkGlow(local: vec2f, colour: vec3f) -> vec4f {
  let across = 1.0 - abs(local.x);
  return vec4f(colour * across * (0.5 + 0.5 * local.y), 0.0);
}

// The light of fire this hot: dark red, orange, yellow, white at 1.
fn burning(heat: f32) -> vec3f {
  let h = clamp(heat, 0.0, 1.2);
  return vec3f(1.35 * smoothstep(0.08, 0.6, h), 1.0 * smoothstep(0.22, 0.95, h), 0.75 * smoothstep(0.6, 1.1, h));
}

// Smoke with fire in it (in.colour: how hot the fire is, the smoke's opacity), or dust.
fn lumpColour(in: Out, shape: u32) -> vec4f {
  let seed = in.seed;
  let thick = lump(in.local, seed);
  let a = in.colour.a * thick;
  let light = lumpLight(in.local, thick, seed, in.sun);
  let tone = select(SMOKE_TONE, in.ground * DUST_TONE, shape == SHAPE_DUST);
  let billows = noise(in.local * 2.6 + seed * 13.0);
  let veins = 0.6 * billows + 0.4 * noise(in.local * 6.3 + seed * 53.0 + billows);
  let heat = in.colour.r * thick * (0.6 + 0.65 * veins);
  return vec4f(tone * light * a + burning(heat) * a, a);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (in.shape == SHAPE_SPARK) {
    if (frame.mode.x == 1u) { discard; }
    return sparkGlow(in.local, in.colour.rgb);
  }
  let shape = in.shape & 0xffu;
  if (shape == SHAPE_JET || shape == SHAPE_CLOD || shape == SHAPE_CHIP) {
    if (frame.mode.x == 1u) { discard; }
    if (shape == SHAPE_JET) { return jetColour(in); }
    return tumbling(in, shape);
  }
  let r = length(in.local);
  if (r >= 1.0) { discard; }
  if (shape == SHAPE_EARTH || shape == SHAPE_WAVE) {
    if (frame.mode.x == 1u) { discard; }
    if (shape == SHAPE_WAVE) { return waveColour(in); }
    return earthColour(in);
  }
  if (shape == SHAPE_BILLOW || shape == SHAPE_DUST) {
    if (frame.mode.x == 1u) { discard; }
    return lumpColour(in, shape);
  }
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
  var colour = in.colour.rgb * t.x;
  if (look(LOOK_SMOKE) && a > 0.0 && uneven(shape) && shape != SHAPE_FIRE) { colour = litSmoke(in, colour, a); }
  return vec4f(colour, a);
}

// BAR's smoke in the sun: its own colour brighter on the lit side of its lumps, never as dark as soot.
fn litSmoke(in: Out, colour: vec3f, a: f32) -> vec3f {
  let light = lumpLight(in.local, lump(in.local, in.seed), in.seed, in.sun);
  return max(colour, SMOKE_TONE * a) * light;
}
