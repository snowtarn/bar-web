// How much of the sunlight reaches a point (0..1), read from the shadow map
// (scene's shadow-view.ts), 1 where none is drawn or the map does not reach, and past the hills.
#include "ground-shade.wgsl"
#include "clouds.wgsl"
fn sunlightAt(world: vec3f, normal: vec3f) -> f32 {
  return shadowLight(world, normal) * cloudLight(world);
}

fn shadowLight(world: vec3f, normal: vec3f) -> f32 {
  let shadows = frame.shadowLook;
  if (shadows.x == 0.0) { return 1.0; }
  let at = frame.shadow * vec4f(world + normal * shadows.z, 1.0);
  let uv = vec2f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y);
  let lit = shadowEdge(uv, at.z);
  let reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0); // fades at the map's edge
  return mix(1.0, min(mix(1.0, lit, reached), sunOverHills(world)), shadows.y);
}

fn shadowEdge(uv: vec2f, depth: f32) -> f32 {
  if (look(LOOK_SHADOWS)) { return softEdge(uv, depth); }
  // Four reads, each of the four texels around it: a soft edge three texels wide.
  return fourReads(uv, depth, frame.shadowLook.w * 0.75) / 4.0;
}

fn fourReads(uv: vec2f, depth: f32, near: f32) -> f32 {
  return shadowRead(uv + vec2f(-near, -near), depth) + shadowRead(uv + vec2f(near, -near), depth)
    + shadowRead(uv + vec2f(-near, near), depth) + shadowRead(uv + vec2f(near, near), depth);
}

// The edge as wide as what throws the shadow is far, sharp where it stands: its distance is
// looked for around the point (SEARCHED places), then the edge is read in TAPS places of a disc. Most
// points are far from any edge: the depths around them (shadow-range.wgsl) say so in one read.
const SUN_WIDTH = 0.02;  // the edge's half width over the distance (the real sun's is 0.005)
const WIDEST = 6.0;      // elmos
const SEARCHED = 16;
const TAPS = 12;
const SEARCHABLE = f32(SCENE_SHADOW_TILE * SCENE_SHADOW_TILES_AROUND); // texels
fn softEdge(uv: vec2f, depth: f32) -> f32 {
  let elmo = 0.5 * length(vec3f(frame.shadow[0].x, frame.shadow[1].x, frame.shadow[2].x)); // in uv
  let deep = length(vec3f(frame.shadow[0].z, frame.shadow[1].z, frame.shadow[2].z)); // an elmo in depth
  let texel = frame.shadowLook.w;
  let range = depthsAround(uv);
  if (depth <= range.x) { return 1.0; }
  if (depth > range.y) { return 0.0; }
  let away = casterDistance(uv, depth, clamp(WIDEST * elmo, 2.0 * texel, SEARCHABLE * texel)) / deep;
  if (away < 0.0) { return 1.0; }
  let wide = max(min(away * SUN_WIDTH, WIDEST) * elmo, texel * 0.8);
  var lit = 0.0;
  for (var i = 0; i < TAPS; i++) { lit += shadowRead(uv + spiral(i, TAPS) * wide, depth); }
  return lit / f32(TAPS);
}

// The least and the greatest depth of the shadow map around a point.
fn depthsAround(uv: vec2f) -> vec2f {
  let at = clamp(uv, vec2f(0.0), vec2f(0.99999)) * vec2f(textureDimensions(shadowRange));
  return textureLoad(shadowRange, vec2i(at), 0).xy;
}

// How far, in depth, what shades the point is on average within `reach`; below 0: nothing does.
fn casterDistance(uv: vec2f, depth: f32, reach: f32) -> f32 {
  let size = 1.0 / frame.shadowLook.w;
  var sum = 0.0;
  var found = 0.0;
  for (var i = 0; i < SEARCHED; i++) {
    let at = vec2i(clamp(uv + spiral(i, SEARCHED) * reach, vec2f(0.0), vec2f(0.99999)) * size);
    let there = textureLoad(shadowMap, at, 0);
    if (there < depth) { sum += depth - there; found += 1.0; }
  }
  return select(-1.0, sum / max(found, 1.0), found > 0.0);
}

// Place i of n spread evenly over a disc of radius 1.
fn spiral(i: i32, n: i32) -> vec2f {
  let angle = f32(i) * 2.399963;
  return vec2f(cos(angle), sin(angle)) * sqrt((f32(i) + 0.5) / f32(n));
}

fn shadowRead(uv: vec2f, depth: f32) -> f32 {
  return textureSampleCompareLevel(shadowMap, shadowSampler, uv, depth);
}
