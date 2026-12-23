// Bursts of sparks where laser beams hit and of lightning where EMP weapons do (scene's sparks.ts):
// a few streaks from one place, each a ribbon of straight pieces that faces the camera. Sparks fly out
// and fall, lightning stands jagged and flickers. The lightning's colours, width and life are those of
// BAR's gadget (gfx_emp_lightning.lua). Added to what is behind.
#include "include/frame.wgsl"

// sparks.ts SPARK_FLOATS
struct Burst {
  place: vec3f,
  reach: f32,
  age: f32,       // 0..1 of its life
  seed: f32,      // 0..1
  lightning: f32, // 1, or 0: sparks
  strength: f32,
}
@group(0) @binding(1) var<storage, read> bursts: array<Burst>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) across: f32, // -1..1
  @location(1) @interpolate(flat) light: vec2f, // how bright, 1 for lightning
}

const EDGE = 7.0;    // the ribbon's width, times its bright core's
const TAIL = 0.45;   // of a spark's way
const FALL = 0.35;   // of its reach
const JAGGED = 0.13; // how far lightning strays, of its reach

// 0..1 from the whole number n.
fn random(n: u32) -> f32 {
  var x = n;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  return f32((x ^ (x >> 16u)) >> 8u) / 16777216.0;
}

// In a cube from -1 to 1.
fn random3(n: u32) -> vec3f {
  return vec3f(random(n), random(n + 1u), random(n + 2u)) * 2.0 - 1.0;
}

// The joint `t` (0..1) of the way along a streak that goes `way`, from the burst's middle.
fn joint(b: Burst, way: vec3f, t: f32, n: u32) -> vec3f {
  if (b.lightning > 0.5) {
    return way * t + random3(n) * b.reach * JAGGED * min(t * 2.0, 1.0);
  }
  let head = 1.0 - (1.0 - b.age) * (1.0 - b.age);
  let at = mix(max(head - TAIL, 0.0), head, t);
  return way * at - vec3f(0.0, b.reach * FALL * at * at, 0.0);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let b = bursts[instance];
  let c = index % 6u;
  let piece = (index / 6u) % u32(SCENE_SPARK_PIECES);
  let streak = index / 6u / u32(SCENE_SPARK_PIECES);
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let far = select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
  let n = u32(b.seed * 65536.0) * 256u + streak * 32u;
  let eye = frame.eye.xyz - b.place;
  let away = length(eye);
  // up and towards the camera, or half of it would be in what was hit
  let out3 = normalize(random3(n) + vec3f(0.0, 0.6, 0.0) + eye / away * 0.5);
  let way = out3 * b.reach * (0.5 + 0.5 * random(n + 3u));
  let pieces = f32(SCENE_SPARK_PIECES);
  let start = joint(b, way, f32(piece) / pieces, n + 4u + piece * 3u);
  let end = joint(b, way, f32(piece + 1u) / pieces, n + 7u + piece * 3u);
  let t = (f32(piece) + far) / pieces;
  let width = mix(min(b.reach * 0.035, 0.9) * t, b.reach * 0.024 * (1.0 - 0.7 * t), b.lightning) * 0.5;
  let least = 0.6 * away / frame.viewport.w;
  let drawn = max(width, least); // a thinner one is drawn as wide as that, dimmer
  let right = normalize(cross(end - start, eye) + vec3f(1e-4, 0.0, 0.0));
  let world = b.place + mix(start, end, far) + right * side * drawn * EDGE;
  let flicker = mix(1.0, step(0.25, random(n + 28u + u32(b.age * 4.0))), b.lightning);
  var out: Out;
  out.position = frame.viewProjection * vec4f(world, 1.0);
  out.across = side;
  out.light = vec2f(b.strength * (1.0 - b.age * b.age) * flicker * width / drawn, b.lightning);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let x = abs(in.across);
  let core = 1.0 - smoothstep(0.07, 0.2, x);
  let glow = (1.0 - x) * (1.0 - x) * 0.7;
  if (frame.mode.x == 1u) {
    if (core * in.light.x < 0.5) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  let colour = mix(vec3f(1.0, 0.55, 0.2), vec3f(0.4, 0.6, 1.0), in.light.y);
  let heart = mix(vec3f(1.0, 0.85, 0.6), vec3f(0.8, 0.9, 1.0), in.light.y);
  return vec4f((colour * glow + heart * core) * in.light.x, 0.0);
}
