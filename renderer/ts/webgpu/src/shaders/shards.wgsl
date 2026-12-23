// Pieces of metal that fly from units and buildings that die (scene's shards.ts): each a flat, uneven tetrahedron
// made from its seed, turned about an axis of its own, lit by the sun, glowing while it is hot.
#include "include/frame.wgsl"

// shards.ts SHARD_FLOATS
struct Shard {
  place: vec3f,
  size: f32, // half its length (elmos)
  turn: f32, // radians
  seed: f32, // 0..1
  heat: f32, // 1 glowing, 0 cold
  unused: f32,
}
@group(0) @binding(1) var<storage, read> shards: array<Shard>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) @interpolate(flat) colour: vec3f,
}

const FLAT = 0.45; // its thickness, of its length
const HOT = vec3f(1.7, 0.62, 0.1);

// Some number in 0..1 of the shard, its k-th.
fn some(seed: f32, k: f32) -> f32 {
  return fract(seed * (91.7 + k * 37.3) + k * 0.371);
}

// Its corner c (0 to 3), before it is turned.
fn corner(seed: f32, c: u32) -> vec3f {
  let corners = array(vec3f(1.0, 1.0, 1.0), vec3f(1.0, -1.0, -1.0), vec3f(-1.0, 1.0, -1.0), vec3f(-1.0, -1.0, 1.0));
  let k = f32(c) * 3.0;
  let uneven = vec3f(some(seed, k), some(seed, k + 1.0), some(seed, k + 2.0)) * 0.8 + 0.3;
  return corners[c] * uneven * vec3f(1.0, FLAT, 0.7);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let s = shards[instance];
  // face f lies opposite corner f
  let face = index / 3u;
  let a = corner(s.seed, (face + 1u) % 4u);
  let b = corner(s.seed, (face + 2u) % 4u);
  let c = corner(s.seed, (face + 3u) % 4u);
  let axis = normalize(vec3f(some(s.seed, 13.0), some(s.seed, 14.0), some(s.seed, 15.0)) - 0.5 + vec3f(0.0, 0.01, 0.0));
  let half = s.turn * 0.5 + s.seed * 3.0;
  let q = vec4f(axis * sin(half), cos(half));
  let across = cross(b - a, c - a);
  let n = rotateBy(q, normalize(across * sign(dot(across, a))));
  let at = array(a, b, c)[index % 3u];
  var out: Out;
  out.world = s.place + rotateBy(q, at) * s.size;
  out.position = frame.viewProjection * vec4f(out.world, 1.0);
  let steel = vec3f(0.32, 0.33, 0.35) * (0.6 + 0.8 * some(s.seed, 16.0));
  let v = normalize(frame.eye.xyz - s.place);
  let glint = pow(max(dot(n, normalize(v + frame.sun.xyz)), 0.0), 12.0);
  let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(dot(n, frame.sun.xyz), 0.0);
  let cold = steel * light + frame.modelDiffuse.rgb * glint * 0.3;
  out.colour = cold * (1.0 - s.heat) + HOT * s.heat * s.heat * (0.35 + 0.65 * abs(dot(n, v)));
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { return classColour(CLASS_EFFECT, 0u); }
  return vec4f(hazed(in.colour, in.world), 1.0);
}
