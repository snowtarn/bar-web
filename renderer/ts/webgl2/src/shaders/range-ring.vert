// Range rings following the terrain (webgpu's range-ring.wgsl), from three vec4
// attributes (range-rings.ts RANGE_RING_FLOATS).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

layout(location = 0) in vec4 ring; // x, z, radius, width
layout(location = 1) in vec4 tint;
layout(location = 2) in vec4 arc; // from, to, fade start, fade end
out vec4 vColour;

const uint SEGMENTS = uint(SCENE_RANGE_SEGMENTS);
const float LIFT = float(SCENE_RANGE_LIFT);
const float LIFT_PER_DISTANCE = float(SCENE_RANGE_LIFT_PER_DISTANCE);

void main() {
  const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(0, 1), uvec2(1, 0), uvec2(1, 1), uvec2(0, 1));
  uint index = uint(gl_VertexID);
  uvec2 c = corners[index % 6u];
  uint segment = index / 6u + c.x;
  float angle = mix(arc.x, arc.y, float(segment) / float(SEGMENTS));
  vec2 direction = vec2(cos(angle), sin(angle));
  vec2 middle = ring.xy + direction * ring.z;
  float ground = groundAt(middle.x, middle.y);
  float away = distance(frame.eye.xyz, vec3(middle.x, ground, middle.y));
  float height = ground + LIFT + away * LIFT_PER_DISTANCE;
  float reach = 0.5 * ring.w * away / frame.viewport.w;
  vec2 p = middle + direction * reach * (c.y == 1u ? 1.0 : -1.0);
  gl_Position = clipOf(vec3(p.x, height, p.y));
  vColour = tint;
  if (arc.w > 0.0) {
    // as BAR's rings: the whole ring fades by the distance of its centre to the camera
    float centre = distance(frame.eye.xyz, vec3(ring.x, groundAt(ring.x, ring.y), ring.y));
    vColour.a *= clamp((arc.w - centre) / max(arc.w - arc.z, 1.0), 0.0, 1.0);
  }
}
