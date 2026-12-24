// The dirty soil at the walls of buildings (scene's unit-contacts.ts), narrow and ragged. Its colour is
// a factor of the ground's, 0.5 leaving it as it is (passes/ground-contacts.ts), so that the ground
// keeps its light, shadows, fog and haze. Where the soil of neighbours meets only the dirtier is drawn.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"
#include "include/noise.wgsl"

struct Contact {
  place: vec4f, // the building's x, y, z, how opaque it is
  sides: vec4f, // the direction of its x axis on the ground, the plate's half sizes x and z
  shape: vec4f, // the footprint's half sizes x and z, how far the dirt reaches beyond them
  neighbours: array<f32, 8>, // the contacts its soil may meet, below 0: none
}
@group(0) @binding(2) var<storage, read> contacts: array<Contact>;
@group(0) @binding(3) var groundPicture: texture_2d<f32>;
@group(0) @binding(4) var pictureSampler: sampler;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec2f,
  @location(1) @interpolate(flat) contact: u32,
  @location(2) @interpolate(flat) strength: f32,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let place = contacts[instance].place;
  let sides = contacts[instance].sides;
  let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
  let at = corner * sides.zw;
  var out: Out;
  out.position = plateAt(place.xyz, sides, corner);
  out.world = place.xz + sides.xy * at.x + vec2f(-sides.y, sides.x) * at.y;
  out.contact = instance;
  // None under what floats.
  out.strength = 1.0 - smoothstep(6.0, 16.0, abs(place.y - terrainAt(place.x, place.z)));
  return out;
}

const EARTH = vec3f(1.16, 0.98, 0.78); // the hue of soil
const EARTHY = 0.45;                   // how much of it the ground's own colour takes
const SOILED = 0.78;                   // and how dark it is over it
const PICTURE_LEVEL = 2.0;

// The factor that turns the ground at a place into soil: the ground's own colour, dirtier and darker.
fn soil(world: vec2f) -> vec3f {
  let ground = max(textureSampleLevel(groundPicture, pictureSampler, world / mapSize(), PICTURE_LEVEL).rgb, vec3f(0.02));
  return min(SOILED * mix(ground, dot(ground, LUMA) * EARTH, EARTHY) / ground, vec3f(1.4));
}

// How dirty a contact makes the ground at a place: most at the wall, then ragged, 0 at the plate's edge.
fn dirt(contact: u32, world: vec2f, ragged: f32) -> f32 {
  let place = contacts[contact].place;
  let side = contacts[contact].sides.xy;
  let shape = contacts[contact].shape;
  let off = world - place.xz;
  let at = vec2f(dot(off, side), dot(off, vec2f(-side.y, side.x)));
  let round = min(min(shape.x, shape.y) * 0.6, 20.0);
  let corner = max(abs(at) - shape.xy + round, vec2f(0.0));
  let beyond = max(length(corner) - round, 0.0) / shape.z;
  return place.w * (1.0 - smoothstep(0.0, 0.85, beyond + 1.1 * (ragged - 0.45))) * (1.0 - smoothstep(0.8, 1.0, beyond));
}

// Whether a neighbour's soil is the one to show here: the dirtier, of two alike the first.
fn covered(contact: u32, much: f32, world: vec2f, ragged: f32) -> bool {
  for (var i = 0u; i < 8u; i++) {
    let other = contacts[contact].neighbours[i];
    if (other < 0.0) { return false; }
    let theirs = dirt(u32(other), world, ragged);
    if (theirs > much || (theirs == much && u32(other) < contact)) { return true; }
  }
  return false;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let ragged = 0.55 * noise(in.world * 0.13) + 0.45 * noise(in.world * 0.37);
  let much = dirt(in.contact, in.world, ragged);
  if (frame.mode.x == 1u || much < 0.02 || covered(in.contact, much, in.world, ragged)) { discard; }
  return vec4f(0.5 * mix(vec3f(1.0), soil(in.world), much * in.strength), 1.0);
}
