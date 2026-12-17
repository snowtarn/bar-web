// The map beyond its edges, as BAR's Map Edge Extension widget draws it (scene's
// map-edge.ts): eight copies of the map around it, each mirrored across the edge
// or corner it touches, as a grid of EDGE_CELLS cells a side over the part that
// shows (EDGE_BAND map sizes out, the map's width along an edge). Coloured by the
// mirrored minimap at a lower luminance, lit by the mirrored ground's normals,
// hazed, and faded into the sky (skyAt: below the horizon the map's water plane
// colour). Opaque, depth tested and written; drawn after the terrain, before the
// water, which continues over it where the map has the engine's endless ocean.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/edge-at.wgsl"

@group(0) @binding(2) var mapTexture: texture_2d<f32>;
@group(0) @binding(3) var mapSampler: sampler;
@group(0) @binding(4) var groundNormals: texture_2d<f32>; // ground-normals.ts: x and z

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec2f,
  @location(1) height: f32,
}

// Copy k (0 to 7) of the eight around the map: its offset in map sizes, -1 to 1 along each axis.
fn copyOffset(k: u32) -> vec2i {
  let i = select(k, k + 1u, k >= 4u); // the map itself (4) is not a copy
  return vec2i(i32(i % 3u), i32(i / 3u)) - 1;
}

// t (0 to 1) across the copy along an axis: its edge outwards where it is off the map, else across it.
fn copyAxis(t: f32, offset: i32, size: f32) -> f32 {
  let out = t * size * f32(SCENE_EDGE_BAND);
  if (offset < 0) { return -out; }
  if (offset > 0) { return size + out; }
  return t * size;
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) copy: u32) -> Out {
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let n = u32(SCENE_EDGE_CELLS);
  let quad = index / 6u;
  let t = vec2f(vec2u(quad % n, quad / n) + corners[index % 6u]) / f32(n);
  let offset = copyOffset(copy);
  let size = mapSize();
  let world = vec2f(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
  var out: Out;
  out.height = extendedHeight(world);
  out.position = frame.viewProjection * vec4f(world.x, out.height, world.y, 1.0);
  out.world = world;
  return out;
}

// The ground's normal at the mirrored point, turned back across the edges.
fn edgeNormal(world: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(groundNormals));
  let s = mirroredOnMap(world);
  let xz = textureSample(groundNormals, mapSampler, (s / frame.terrainScale.x + 0.5) / size).xy;
  let flip = select(vec2f(1.0), vec2f(-1.0), outsideMap(world) > vec2f(0.0));
  let n = xz * flip;
  return vec3f(n.x, sqrt(max(1.0 - dot(n, n), 0.0)), n.y);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  // every sample first, in uniform control flow
  let minimap = textureSample(mapTexture, mapSampler, mirroredOnMap(in.world) / mapSize()).rgb;
  let normal = edgeNormal(in.world);
  let alpha = edgeAlpha(in.world);
  if (frame.mode.x == 1u || alpha <= 0.0) { discard; } // not counted as ground by the class checks
  let luma = dot(minimap, LUMA);
  let dimmed = minimap - (luma - min(1.0, luma * f32(SCENE_EDGE_BRIGHTNESS)));
  let lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3f(0.0), vec3f(1.0));
  let p = vec3f(in.world.x, in.height, in.world.y);
  let seen = hazed(lit, p);
  return vec4f(mix(skyAt(normalize(p - frame.eye.xyz)), seen, alpha), 1.0);
}
