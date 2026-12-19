// The minimap, drawn last into its rectangle of the frame's pass (scissored
// to it): the map's picture with the water and the fog, a square per unit, the
// camera's outline. Positions are in pixels of the canvas (frame.viewport).
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/sea-floor.wgsl"

struct Minimap {
  rect: vec4f,              // x, y, width, height in pixels from the canvas's top left
  map: vec4f,               // the map's size in elmos (xy), pixels per CSS pixel (z), unused
  corners: array<vec4f, 2>, // the camera's outline: four corners' world x, z
}
@group(0) @binding(9) var<uniform> minimap: Minimap;
@group(0) @binding(2) var<storage, read> dots: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
@group(0) @binding(4) var mapTexture: texture_2d<f32>;
@group(0) @binding(5) var mapSampler: sampler;
@group(0) @binding(6) var<storage, read> fogField: array<u32>;
@group(0) @binding(7) var<storage, read> orders: array<vec4f>; // order-lines.ts segments
@group(0) @binding(8) var<storage, read> shapes: array<vec4f>; // minimap-shapes.ts, four vec4 each
#include "include/fog-shade.wgsl"

const DOT_UNIT = 0u;     // minimap.ts DotKind
const DOT_RADAR = 1u;
const DOT_GHOST = 2u;
const DOT_SELECTED = 3u;
const RADAR_COLOUR = vec3f(0.75, 0.75, 0.75);
const OUTLINE = vec4f(1.0, 1.0, 1.0, 0.85);
const QUAD = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));

// A point in the minimap (pixels from its top left) in the canvas's clip space.
fn clipOf(p: vec2f) -> vec4f {
  let px = minimap.rect.xy + p;
  return vec4f(px.x / frame.viewport.x * 2.0 - 1.0, 1.0 - px.y / frame.viewport.y * 2.0, 0.0, 1.0);
}

// World (x, z) in the minimap's pixels.
fn toMinimap(world: vec2f) -> vec2f {
  return world / minimap.map.xy * minimap.rect.zw;
}

struct MapOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vsMap(@builtin(vertex_index) index: u32) -> MapOut {
  var out: MapOut;
  out.uv = QUAD[index];
  out.position = clipOf(out.uv * minimap.rect.zw);
  return out;
}

// The map's picture, tinted under water by depth as the engine's minimap
// tints it (its shading texture), unlit.
@fragment fn fsMap(in: MapOut) -> @location(0) vec4f {
  let world = in.uv * minimap.map.xy;
  let picture = textureSample(mapTexture, mapSampler, in.uv).rgb;
  let colour = picture * seaFloor(vec3f(1.0), 1.0, terrainAt(world.x, world.y));
  return vec4f(fogged(colour, world), 1.0);
}

struct DotOut {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) colour: vec3f,
  @location(2) @interpolate(flat) hollow: f32, // a ghost: only a frame this many pixels from the edge
  @location(3) @interpolate(flat) half: f32,
}

// A unit's square: larger the larger the unit (2 to 9 CSS pixels), a radar contact 2.
@vertex fn vsDot(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> DotOut {
  let dot = dots[instance];
  let code = u32(dot.w);
  let kind = code / 256u;
  let ratio = minimap.map.z;
  let perElmo = minimap.rect.z / minimap.map.x;
  var size = clamp(dot.z * 2.0 * perElmo, 2.0 * ratio, 9.0 * ratio);
  if (kind == DOT_RADAR) { size = 2.0 * ratio; }
  let corner = QUAD[index] * 2.0 - 1.0;
  var out: DotOut;
  out.half = size * 0.5;
  out.local = corner * out.half;
  out.position = clipOf(toMinimap(dot.xy) + out.local);
  out.colour = teams[code % 256u].rgb;
  if (kind == DOT_RADAR) { out.colour = RADAR_COLOUR; }
  if (kind == DOT_SELECTED) { out.colour = vec3f(1.0); }
  out.hollow = select(0.0, ratio, kind == DOT_GHOST);
  return out;
}

@fragment fn fsDot(in: DotOut) -> @location(0) vec4f {
  let inside = in.half - max(abs(in.local.x), abs(in.local.y));
  if (in.hollow > 0.0 && inside > in.hollow) { discard; }
  return vec4f(in.colour, 1.0);
}

struct ShapeOut {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) half: vec2f,
  @location(2) @interpolate(flat) fill: vec4f,
  @location(3) @interpolate(flat) line: vec4f,
  @location(4) @interpolate(flat) params: vec2f, // kind, outline width in pixels
}

// A shape (a disc or a box in the world): a quad over its extent and its outline.
@vertex fn vsShape(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> ShapeOut {
  let geometry = shapes[i * 4u];
  let params = shapes[i * 4u + 3u];
  let half = geometry.zw * minimap.rect.zw / minimap.map.xy;
  let width = params.y * minimap.map.z;
  let local = (QUAD[index] * 2.0 - 1.0) * (half + width);
  var out: ShapeOut;
  out.position = clipOf(toMinimap(geometry.xy) + local);
  out.local = local;
  out.half = half;
  out.fill = shapes[i * 4u + 1u];
  out.line = shapes[i * 4u + 2u];
  out.params = vec2f(params.x, width);
  return out;
}

// How far the point is outside the shape, in pixels (negative inside).
fn outside(in: ShapeOut) -> f32 {
  if (in.params.x == 1.0) {
    let q = abs(in.local) - in.half;
    return max(q.x, q.y);
  }
  return (length(in.local / in.half) - 1.0) * min(in.half.x, in.half.y);
}

@fragment fn fsShape(in: ShapeOut) -> @location(0) vec4f {
  let d = outside(in);
  if (d > 0.0) { discard; }
  return select(in.fill, in.line, d > -in.params.y);
}

// A line a CSS pixel wide from a to b (minimap pixels).
fn lineCorner(a: vec2f, b: vec2f, index: u32) -> vec4f {
  let along = b - a;
  let span = max(length(along), 1e-6);
  let normal = vec2f(-along.y, along.x) / span;
  let q = QUAD[index];
  return clipOf(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}

struct OrderOut {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
}

// The selected units' order lines, by their x and z.
@vertex fn vsOrder(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> OrderOut {
  var out: OrderOut;
  out.position = lineCorner(toMinimap(orders[i * 3u].xz), toMinimap(orders[i * 3u + 1u].xz), index);
  out.colour = vec4f(orders[i * 3u + 2u].rgb, 0.9);
  return out;
}

@fragment fn fsOrder(in: OrderOut) -> @location(0) vec4f {
  return in.colour;
}

fn corner(k: u32) -> vec2f {
  let pair = minimap.corners[(k % 4u) / 2u];
  return select(pair.xy, pair.zw, k % 2u == 1u);
}

// The camera's outline: four lines a CSS pixel wide between the corners.
@vertex fn vsLine(@builtin(vertex_index) index: u32, @builtin(instance_index) side: u32) -> @builtin(position) vec4f {
  let a = toMinimap(corner(side));
  let b = toMinimap(corner(side + 1u));
  let along = b - a;
  let span = max(length(along), 1e-6);
  let normal = vec2f(-along.y, along.x) / span;
  let q = QUAD[index];
  return clipOf(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}

@fragment fn fsLine() -> @location(0) vec4f {
  return OUTLINE;
}
