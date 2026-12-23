// How much of the sunlight reaches a point (0..1), read from the shadow map
// (scene's shadow-view.ts), 1 where none is drawn or the map does not reach, and past the hills.
#include "ground-shade.wgsl"
fn sunlightAt(world: vec3f, normal: vec3f) -> f32 {
  let shadows = frame.shadowLook;
  if (shadows.x == 0.0) { return 1.0; }
  let at = frame.shadow * vec4f(world + normal * shadows.z, 1.0);
  let uv = vec2f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y);
  let lit = shadowEdge(uv, at.z);
  let reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0); // fades at the map's edge
  return mix(1.0, min(mix(1.0, lit, reached), sunOverHills(world)), shadows.y);
}

fn shadowEdge(uv: vec2f, depth: f32) -> f32 {
  if (look(LOOK_SOFT)) { return softEdge(uv, depth); }
  // Four reads, each of the four texels around it: a soft edge three texels wide.
  return fourReads(uv, depth, frame.shadowLook.w * 0.75) / 4.0;
}

fn fourReads(uv: vec2f, depth: f32, near: f32) -> f32 {
  return shadowRead(uv + vec2f(-near, -near), depth) + shadowRead(uv + vec2f(near, -near), depth)
    + shadowRead(uv + vec2f(-near, near), depth) + shadowRead(uv + vec2f(near, near), depth);
}

// The edge as wide as what throws the shadow is far: looked for in eight places, then read in
// two rings.
const SUN_WIDTH = 0.04; // the edge's half width over the distance (the real sun's is 0.005)
const WIDEST = 8.0;    // elmos
fn softEdge(uv: vec2f, depth: f32) -> f32 {
  let elmo = 0.5 * length(vec3f(frame.shadow[0].x, frame.shadow[1].x, frame.shadow[2].x)); // in uv
  let deep = length(vec3f(frame.shadow[0].z, frame.shadow[1].z, frame.shadow[2].z)); // an elmo in depth
  let texel = frame.shadowLook.w;
  let size = 1.0 / texel;
  var sum = 0.0;
  var found = 0.0;
  for (var i = 0; i < 8; i++) {
    let angle = f32(i) * 2.399963;
    let offset = vec2f(cos(angle), sin(angle)) * sqrt((f32(i) + 0.5) / 8.0) * WIDEST * elmo;
    let there = textureLoad(shadowMap, vec2i(clamp(uv + offset, vec2f(0.0), vec2f(1.0 - texel)) * size), 0);
    if (there < depth) { sum += depth - there; found += 1.0; }
  }
  if (found == 0.0) { return 1.0; }
  let wide = clamp(sum / found / deep * SUN_WIDTH, 0.0, WIDEST) * elmo;
  let near = max(wide * 0.35, texel * 0.75);
  let far = max(wide * 0.75, texel * 0.75) * 1.4142;
  let ring = shadowRead(uv + vec2f(far, 0.0), depth) + shadowRead(uv - vec2f(far, 0.0), depth)
    + shadowRead(uv + vec2f(0.0, far), depth) + shadowRead(uv - vec2f(0.0, far), depth);
  return (fourReads(uv, depth, near) + ring) / 8.0;
}

fn shadowRead(uv: vec2f, depth: f32) -> f32 {
  return textureSampleCompareLevel(shadowMap, shadowSampler, uv, depth);
}
