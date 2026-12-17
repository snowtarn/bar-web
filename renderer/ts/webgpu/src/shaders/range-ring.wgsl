// Range rings: a thin band of constant width on the screen round a point (or along an arc of
// it), in the ring's colour, following the terrain (heights sampled per vertex), drawn after
// the terrain and before the units, depth tested (range-rings.ts). A ring's alpha fades out
// over the camera distances it asks for (by its centre's distance, as BAR's rings do), and the line is lifted higher the farther it is.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

@group(0) @binding(2) var<storage, read> rings: array<vec4f>; // x, z, radius, width; colour; arc from, to, fade start, end

const SEGMENTS = u32(SCENE_RANGE_SEGMENTS);
const LIFT = f32(SCENE_RANGE_LIFT); // elmos above the ground
const LIFT_PER_DISTANCE = f32(SCENE_RANGE_LIFT_PER_DISTANCE);

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let ring = rings[instance * 3u];
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let c = corners[index % 6u];
  let segment = index / 6u + c.x;
  let arc = rings[instance * 3u + 2u];
  let angle = mix(arc.x, arc.y, f32(segment) / f32(SEGMENTS));
  let direction = vec2f(cos(angle), sin(angle));
  let middle = vec2f(ring.x, ring.y) + direction * ring.z;
  let ground = groundAt(middle.x, middle.y);
  let away = distance(frame.eye.xyz, vec3f(middle.x, ground, middle.y));
  let height = ground + LIFT + away * LIFT_PER_DISTANCE;
  // The width in elmos at this distance: frame.viewport.w is pixels per elmo at distance 1.
  let reach = 0.5 * ring.w * away / frame.viewport.w;
  let p = middle + direction * reach * select(-1.0, 1.0, c.y == 1u);
  var out: Out;
  out.position = frame.viewProjection * vec4f(p.x, height, p.y, 1.0);
  var colour = rings[instance * 3u + 1u];
  if (arc.w > 0.0) {
    // as BAR's rings: the whole ring fades by the distance of its centre to the camera
    let centre = distance(frame.eye.xyz, vec3f(ring.x, groundAt(ring.x, ring.y), ring.y));
    colour.a *= clamp((arc.w - centre) / max(arc.w - arc.z, 1.0), 0.0, 1.0);
  }
  out.colour = colour;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { return classColour(CLASS_SELECTION, 0u); }
  return in.colour;
}
