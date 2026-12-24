// The marks units leave on the ground behind them (scene's tracks.ts). The colour is a factor of the
// ground's, 0.5 leaving it as it is (passes/tracks.ts), so that the ground keeps its own.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"
#include "include/noise.wgsl"

struct Track {
  place: vec4f, // its middle, how much of it is left
  sides: vec4f, // the direction across it on the ground, its half sizes across and along
  shape: vec4f, // its half sizes, how far the unit had gone, FEET or bands
}
@group(0) @binding(2) var<storage, read> tracks: array<Track>;

const FEET = 1.0;
const PRESSED = vec3f(0.68, 0.65, 0.63); // what a mark leaves of the ground's colour

struct Out {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f, // from its middle, elmos
  @location(1) world: vec2f,
  @location(2) @interpolate(flat) shape: vec4f,
  @location(3) @interpolate(flat) strength: f32,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let track = tracks[instance];
  let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
  let sides = track.sides;
  var out: Out;
  out.position = plateAt(track.place.xyz, sides, corner);
  out.at = corner * sides.zw;
  out.world = track.place.xz + sides.xy * out.at.x + vec2f(-sides.y, sides.x) * out.at.y;
  out.shape = track.shape;
  out.strength = track.place.w;
  return out;
}

// Left and right feet in turn.
fn feet(at: vec2f, along: f32, half: f32, pixel: f32) -> f32 {
  let step = max(half * 1.1, 5.0);
  let foot = along / step;
  let side = select(-1.0, 1.0, fract(foot * 0.5) >= 0.5);
  let off = vec2f(at.x - side * half * 0.55, (fract(foot) - 0.5) * step) / vec2f(half * 0.22, step * 0.38);
  return 1.0 - smoothstep(0.7 - pixel / half, 1.0 + pixel / half, length(off));
}

// Two bands with the prints of their links.
fn bands(at: vec2f, along: f32, half: f32, pixel: f32) -> f32 {
  let wide = half * 0.32;
  let off = abs(abs(at.x) - half + wide) / wide;
  let links = smoothstep(0.2, 0.5, abs(fract(along / 5.0) - 0.5) * 2.0);
  return (1.0 - smoothstep(0.65, 1.0, off)) * mix(links, 0.75, smoothstep(0.6, 1.8, pixel));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let pixel = length(fwidth(in.at));
  if (frame.mode.x == 1u) { discard; }
  let half = in.shape.x;
  let along = in.shape.z + in.at.y + in.shape.y;
  let print = select(bands(in.at, along, half, pixel), feet(in.at, along, half, pixel), in.shape.w == FEET);
  let uneven = 0.6 + 0.4 * noise(in.world * 0.11);
  return vec4f(0.5 * mix(vec3f(1.0), PRESSED, print * uneven * in.strength), 1.0);
}
