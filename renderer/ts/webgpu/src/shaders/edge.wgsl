// The map beyond its edges, as BAR's Map Edge Extension widget draws it (scene's
// map-edge.ts): eight copies of the map around it, each mirrored across the edge
// or corner it touches, as a grid of EDGE_CELLS cells a side over the part that
// shows (EDGE_BAND map sizes out, the map's width along an edge). The cells next to
// the map are the seam's (map-edge.ts), one quad per heightmap square. Coloured by the
// mirrored minimap at a lower luminance, lit by the mirrored ground's normals,
// hazed, and faded into the sky (skyAt: below the horizon the map's water plane
// colour). Opaque, depth tested and written; drawn after the terrain, before the
// water, which continues over it where the map has the engine's endless ocean.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/edge-at.wgsl"
#include "include/clouds.wgsl"
#include "include/water-depth.wgsl"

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

// A copy's vertex: its corner of cell `quad`. A cell of the seam's is drawn as a point, nothing.
fn copyVertex(copy: u32, quad: u32, corner: vec2u) -> vec3f {
  let n = u32(SCENE_EDGE_CELLS);
  let cell = vec2u(quad % n, quad / n);
  let offset = copyOffset(copy);
  let seam = (offset.y == 0 && cell.x == 0u) || (offset.x == 0 && cell.y == 0u);
  let t = vec2f(cell + select(corner, vec2u(0u), seam)) / f32(n);
  let size = mapSize();
  let world = vec2f(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
  return vec3f(world.x, extendedHeight(world), world.y);
}

// The point `p` along a map edge of `size` and `across` it (0 the near edge's side), x first where alongX.
fn alongEdge(p: f32, across: f32, alongX: bool) -> vec2f {
  return select(vec2f(across, p), vec2f(p, across), alongX);
}

// The height of a copy's grid `p` along an edge of size.x and a share `v` into the cells next to
// the seam, each `deep` (map-edge.ts cellHeight).
fn gridHeight(p: f32, size: vec2f, deep: f32, v: f32, far: bool, alongX: bool) -> f32 {
  let cell = size.x / f32(SCENE_EDGE_CELLS);
  let start = floor(p / cell) * cell;
  let u = (p - start) / cell;
  let near = select(-deep, size.y + deep, far);
  let next = select(-2.0 * deep, size.y + 2.0 * deep, far);
  let h10 = extendedHeight(alongEdge(start + cell, near, alongX));
  let h01 = extendedHeight(alongEdge(start, next, alongX));
  if (u + v < 1.0) {
    let h00 = extendedHeight(alongEdge(start, near, alongX));
    return h00 + u * (h10 - h00) + v * (h01 - h00);
  }
  let h11 = extendedHeight(alongEdge(start + cell, next, alongX));
  return h11 + (1.0 - u) * (h01 - h11) + (1.0 - v) * (h10 - h11);
}

// The seam's vertex: quad 0 of a square is the flap under the ground, quad 1 the ground out to
// just under the copy's grid. The squares go along the edges at z = 0 and its far side, then at x = 0 and its.
fn seamVertex(quad: u32, corner: vec2u) -> vec3f {
  let squares = frame.terrain.xy - 1u;
  let alongX = quad / 2u < 2u * squares.x;
  let square = select(quad / 2u - 2u * squares.x, quad / 2u, alongX);
  let count = select(squares.y, squares.x, alongX);
  let size = select(mapSize().yx, mapSize(), vec2<bool>(alongX)); // along the edge, across the map
  let far = square / count == 1u;
  let s = frame.terrainScale.x;
  let step = square % count + corner.x;
  let p = f32(step) * s;
  let row = quad % 2u + corner.y; // 0 under the ground, 1 at the edge, 2 at the copy's grid
  if (row == 2u) {
    let deep = size.y * f32(SCENE_EDGE_BAND) / f32(SCENE_EDGE_CELLS);
    // at a corner of the map it ends where the corner's copy does
    let overlap = select(f32(SCENE_SEAM_OVERLAP), 0.0, step == 0u || step == count);
    let world = alongEdge(p, select(-deep - overlap, size.y + deep + overlap, far), alongX);
    return vec3f(world.x, gridHeight(p, size, deep, overlap / deep, far, alongX) - overlap / 8.0, world.y);
  }
  let under = select(0.0, s, row == 0u);
  let world = alongEdge(p, select(under, size.y - under, far), alongX);
  return vec3f(world.x, terrainAt(world.x, world.y) - 0.5 * under, world.y);
}

@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let corner = corners[index % 6u];
  let quad = index / 6u;
  let cells = u32(SCENE_EDGE_CELLS) * u32(SCENE_EDGE_CELLS);
  let copies = u32(SCENE_EDGE_COPIES) * cells;
  var p: vec3f;
  if (quad < copies) { p = copyVertex(quad / cells, quad % cells, corner); }
  else { p = seamVertex(quad - copies, corner); }
  var out: Out;
  out.height = p.y;
  out.position = frame.viewProjection * vec4f(p, 1.0);
  out.world = p.xz;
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
  let soft = textureSampleBias(mapTexture, mapSampler, mirroredOnMap(in.world) / mapSize(), 4.0).rgb;
  let normal = edgeNormal(in.world);
  let alpha = edgeAlpha(in.world);
  if (frame.mode.x == 1u || alpha <= 0.0) { discard; } // not counted as ground by the class checks
  let around = skyAt(normalize(vec3f(in.world.x, in.height, in.world.y) - frame.eye.xyz));
  if (look(LOOK_BEYOND)) { return vec4f(mix(around, beyond(minimap, soft, normal, around, in), alpha), 1.0); }
  let luma = dot(minimap, LUMA);
  let dimmed = minimap - (luma - min(1.0, luma * f32(SCENE_EDGE_BRIGHTNESS)));
  let lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3f(0.0), vec3f(1.0));
  let p = vec3f(in.world.x, in.height, in.world.y);
  let seen = hazed(groundTone(lit), p);
  return vec4f(mix(around, seen, alpha), 1.0);
}

// The land beyond the map, calm: its colours greyed and darkened from the border on, its detail
// and its relief lost with the distance, until only the sky's colour, dimmed, is left, or the
// colour `around` the land where the map lies in an ocean.
fn beyond(minimap: vec3f, soft: vec3f, normal: vec3f, around: vec3f, in: Out) -> vec3f {
  let out = length(outsideMap(in.world));
  let far = 1.0 - exp(-out / BEYOND_FADE);
  let ground = mix(minimap, soft, smoothstep(0.0, 0.5, far));
  let grey = mix(vec3f(dot(ground, LUMA)), ground, 0.75 - 0.35 * far);
  let light = clamp(dot(normal, frame.sun.xyz), 0.0, 1.0) * cloudLight(vec3f(in.world.x, in.height, in.world.y));
  let lit = grey * (0.35 + 0.65 * light);
  let border = mix(1.0, BEYOND_DARK, smoothstep(0.0, BEYOND_BORDER, out));
  let p = vec3f(in.world.x, in.height, in.world.y);
  let end = mix(airColour() * BEYOND_AIR, around, frame.outside.w);
  return hazed(mix(underSea(lit * border, -in.height, light), end, far), p);
}

// The sea's own colour goes on beyond the border.
fn underSea(ground: vec3f, depth: f32, light: f32) -> vec3f {
  if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) { return ground; }
  return waterBody(ground, depth, light);
}
const BEYOND_FADE = 1500.0; // elmos out over which most of the land is lost
const BEYOND_BORDER = 40.0; // elmos over which it darkens at the border
const BEYOND_DARK = 0.55;
const BEYOND_AIR = 0.34;
