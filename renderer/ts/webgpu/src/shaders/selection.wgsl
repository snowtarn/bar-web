// Selection markers: a ring on the ground around each selected unit, in its
// team colour, following the terrain (heights sampled per vertex), drawn after
// the terrain and before the units, depth tested, so a unit stands on its ring.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

@group(0) @binding(2) var<storage, read> rings: array<vec4f>; // x, z, radius, team
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;

const SEGMENTS = u32(SCENE_RING_SEGMENTS);
const INNER = SCENE_RING_INNER;
const LIFT = f32(SCENE_RING_LIFT); // elmos above the ground

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
}


@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let ring = rings[instance];
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let c = corners[index % 6u];
  let segment = index / 6u + c.x;
  let angle = f32(segment % SEGMENTS) / f32(SEGMENTS) * 6.2831853;
  let r = ring.z * select(INNER, 1.0, c.y == 1u);
  let x = ring.x + cos(angle) * r;
  let z = ring.y + sin(angle) * r;
  var out: Out;
  out.position = frame.viewProjection * vec4f(x, groundAt(x, z) + LIFT, z, 1.0);
  out.colour = vec4f(teams[u32(ring.w) % 256u].rgb, frame.ui.z);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { return classColour(CLASS_SELECTION, 0u); }
  return in.colour;
}
