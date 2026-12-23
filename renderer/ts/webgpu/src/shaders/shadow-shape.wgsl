// Shadow shapes (scene's shadow-shapes.ts): the shadow of a unit's model box on the ground,
// where no shadow map is drawn. The box's shadow is its footprint swept along the sunlight,
// from below its underside (at its foot, or fallen away from a flying unit) to where its
// top's light meets the ground.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

struct Shape {
  place: vec4f, // the box's middle x, its underside's height, its middle z, how high it is
  sides: vec4f, // the direction of its x axis on the ground, its half sizes x and z
}
@group(0) @binding(2) var<storage, read> shapes: array<Shape>;

const DARKNESS = 0.5;
const FILLED = 0.8; // how much of its box a model fills
const SOFT = 4.0;   // the shadow's edge fades over twice this (elmos)
const LIFT = 1.0;   // elmos above the ground

struct Out {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f, // from the middle of the shadow, along the box's sides
  @location(1) @interpolate(flat) sweep: vec2f, // half the way the footprint is swept, along them
  @location(2) @interpolate(flat) half: vec2f,  // the footprint's half sizes
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let shape = shapes[instance];
  let place = shape.place;
  let half = shape.sides.zw * FILLED;
  let fall = -frame.sun.xz / max(frame.sun.y, f32(SCENE_LOWEST_SUN)); // per elmo of height
  let above = max(place.y - groundAt(place.x, place.z), 0.0);
  let sweep = fall * place.w * FILLED / 2.0;
  let middle = place.xz + fall * above + sweep;
  // A square around the shadow, along the light.
  let along = select(vec2f(1.0, 0.0), normalize(sweep), dot(sweep, sweep) > 0.0);
  let reach = length(half) + SOFT;
  let corner = gridCorner(index) * vec2f(reach + length(sweep), reach);
  let offset = along * corner.x + vec2f(-along.y, along.x) * corner.y;
  let p = middle + offset;
  var out: Out;
  out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
  out.local = alongSides(offset, shape.sides.xy);
  out.sweep = alongSides(sweep, shape.sides.xy);
  out.half = half;
  return out;
}

// Vertex `index` of a grid of SHADOW_SHAPE_CELLS cells a side, from -1 to 1.
fn gridCorner(index: u32) -> vec2f {
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let n = u32(SCENE_SHADOW_SHAPE_CELLS);
  let cell = index / 6u;
  let at = vec2u(cell % n, cell / n) + corners[index % 6u];
  return vec2f(at) / f32(n) * 2.0 - 1.0;
}

// v along the box's x axis (direction `x` on the ground) and its z axis.
fn alongSides(v: vec2f, x: vec2f) -> vec2f {
  return vec2f(dot(v, x), dot(v, vec2f(-x.y, x.x)));
}

// How far p is outside a rectangle swept from -sweep to sweep (negative: inside): the
// shadow is what lies between three pairs of parallel lines, the rectangle's two and the
// light's.
fn outside(p: vec2f, half: vec2f, sweep: vec2f) -> f32 {
  let sides = abs(p) - half - abs(sweep);
  let across = vec2f(-sweep.y, sweep.x) / max(length(sweep), 1e-3);
  return max(max(sides.x, sides.y), abs(dot(p, across)) - dot(half, abs(across)));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let shade = 1.0 - smoothstep(-SOFT, SOFT, outside(in.local, in.half, in.sweep));
  if (frame.mode.x == 1u || shade <= 0.0) { discard; }
  return vec4f(0.0, 0.0, 0.0, DARKNESS * shade);
}
