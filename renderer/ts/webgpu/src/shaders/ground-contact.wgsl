// Where units and buildings meet the ground (scene's unit-contacts.ts), the shade close around a foot
// and the trodden dirt around a building, and the marks units leave behind them (tracks.ts). Its colour is a factor of the ground's, 0.5 leaving it as it
// is (passes/ground-contacts.ts), so that the ground keeps its own colour, light, fog and haze.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"
#include "include/noise.wgsl"

struct Contact {
  place: vec4f, // the unit's x, y, z, how opaque it is
  sides: vec4f, // the direction of its x axis on the ground, the plate's half sizes x and z
  shape: vec4f, // the foot's half sizes x and z, how far the dirt reaches beyond them (a mark: how far its unit had gone), what it is
}
@group(0) @binding(2) var<storage, read> contacts: array<Contact>;

struct Out {
  @builtin(position) position: vec4f,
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
  // None under what floats or is carried.
  let above = abs(contact.place.y - terrainAt(contact.place.x, contact.place.z));
  out.strength = contact.place.w * (1.0 - smoothstep(6.0, 16.0, above));
  return out;
}

const BUILDING = 1.0;
const BANDS = 2.0;
const FEET = 3.0;

const SHADE = vec2f(0.5, 0.15); // how much of the light goes right at the foot of a unit, of a building (it has BAR's plate too)
const SHADE_REACH = 5.0;  // elmos
const DIRT = vec3f(1.06, 0.80, 0.78); // trodden ground over its own colour: grass turns to earth

const PRESSED = vec3f(0.58, 0.55, 0.54); // what a mark leaves of the ground's colour

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let pixel = length(fwidth(in.at));
  if (frame.mode.x == 1u) { discard; }
  var left = vec3f(1.0);
  if (in.shape.w >= BANDS) { left = mix(left, PRESSED, pressed(in, pixel)); } else { left = trodden(in); }
  return vec4f(0.5 * mix(vec3f(1.0), left, in.strength), 1.0);
}

// How deep the ground is pressed where a unit went: two bands with the prints of their links, or
// left and right feet in turn.
fn pressed(in: Out, pixel: f32) -> f32 {
  let half = in.shape.x;
  let along = in.shape.z + in.at.y + in.shape.y;
  let uneven = 0.6 + 0.4 * noise(in.world * 0.11);
  if (in.shape.w >= FEET) {
    let step = max(half * 1.1, 5.0);
    let foot = along / step;
    let side = select(-1.0, 1.0, fract(foot * 0.5) >= 0.5);
    let off = vec2f(in.at.x - side * half * 0.55, (fract(foot) - 0.5) * step) / vec2f(half * 0.3, step * 0.36);
    return uneven * (1.0 - smoothstep(0.7 - pixel / half, 1.0 + pixel / half, length(off)));
  }
  let wide = half * 0.32;
  let off = abs(abs(in.at.x) - half + wide) / wide;
  let band = 1.0 - smoothstep(0.65, 1.0, off);
  let links = smoothstep(0.2, 0.5, abs(fract(along / 5.0) - 0.5) * 2.0);
  return uneven * band * mix(links, 0.75, smoothstep(0.6, 1.8, pixel));
}

fn trodden(in: Out) -> vec3f {
  let round = min(in.shape.x, in.shape.y) * 0.5;
  let corner = max(abs(in.at) - in.shape.xy + round, vec2f(0.0));
  let beyond = max(length(corner) - round, 0.0);
  let edge = 1.0 - smoothstep(0.7, 1.0, beyond / in.shape.z);
  let building = in.shape.w == BUILDING;
  let shade = select(SHADE.x, SHADE.y, building) * exp(-beyond / SHADE_REACH) * edge;
  let ragged = 0.6 * noise(in.world * 0.07) + 0.4 * noise(in.world * 0.23);
  let dirt = select(0.0, 1.0, building) * edge * (1.0 - smoothstep(0.25, 0.75, beyond / in.shape.z + 0.7 * (ragged - 0.5)));
  return mix(vec3f(1.0), DIRT, dirt * (0.65 + 0.35 * ragged)) * (1.0 - shade);
}
