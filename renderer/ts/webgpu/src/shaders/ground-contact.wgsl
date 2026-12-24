// The dirty soil at the walls of buildings (scene's unit-contacts.ts), narrow and ragged. Its colour is
// a factor of the ground's, 0.5 leaving it as it is (passes/ground-contacts.ts), so that the ground
// keeps its light, shadows, fog and haze. Where the soil of two buildings meets only the dirtier shows:
// it lies the higher the dirtier it is, and is drawn twice, first for its depth alone, then in colour
// where that is still the depth.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"
#include "include/noise.wgsl"

struct Contact {
  place: vec4f, // the building's x, y, z, how opaque it is
  sides: vec4f, // the direction of its x axis on the ground, the plate's half sizes x and z
  shape: vec4f, // the footprint's half sizes x and z, how far the dirt reaches beyond them
}
@group(0) @binding(2) var<storage, read> contacts: array<Contact>;
@group(0) @binding(3) var groundPicture: texture_2d<f32>;
@group(0) @binding(4) var pictureSampler: sampler;

struct Out {
  @builtin(position) @invariant position: vec4f,
  @location(0) at: vec2f, // from its middle, elmos
  @location(1) world: vec2f,
  @location(2) @interpolate(flat) shape: vec4f,
  @location(3) @interpolate(flat) strength: f32,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let contact = contacts[instance];
  let corner = plateCorner(index);
  let sides = contact.sides;
  var out: Out;
  out.position = plateAt(contact.place.xyz, sides, corner);
  out.at = corner * sides.zw;
  out.world = contact.place.xz + sides.xy * out.at.x + vec2f(-sides.y, sides.x) * out.at.y;
  out.shape = contact.shape;
  // None under what floats.
  let above = abs(contact.place.y - terrainAt(contact.place.x, contact.place.z));
  out.strength = contact.place.w * (1.0 - smoothstep(6.0, 16.0, above));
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

// How dirty the ground is: most at the wall, then ragged, 0 at the plate's edge.
fn dirt(in: Out) -> f32 {
  let round = min(min(in.shape.x, in.shape.y) * 0.6, 20.0);
  let corner = max(abs(in.at) - in.shape.xy + round, vec2f(0.0));
  let beyond = max(length(corner) - round, 0.0) / in.shape.z;
  let ragged = 0.55 * noise(in.world * 0.13) + 0.45 * noise(in.world * 0.37);
  return in.strength * (1.0 - smoothstep(0.0, 0.85, beyond + 1.1 * (ragged - 0.45))) * (1.0 - smoothstep(0.8, 1.0, beyond));
}

struct Soil {
  @location(0) factor: vec4f,
  @builtin(frag_depth) depth: f32,
}

const RAISED = 0.5; // elmos, the dirtiest over the clean: under all that is drawn on the ground later

@fragment fn fs(in: Out) -> Soil {
  let much = dirt(in);
  let factor = soil(in.world);
  if (frame.mode.x == 1u || much < 0.02) { discard; }
  let place = vec3f(in.world.x, terrainAt(in.world.x, in.world.y) + PLATE_LIFT + RAISED * much, in.world.y);
  let clip = frame.viewProjection * vec4f(place, 1.0);
  return Soil(vec4f(0.5 * mix(vec3f(1.0), factor, much), 1.0), clip.z / clip.w);
}
