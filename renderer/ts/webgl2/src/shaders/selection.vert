// Selection rings following the terrain (webgpu's selection.wgsl), from one vec4
// attribute (discs.ts RING_FLOATS).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

uniform sampler2D teams;
layout(location = 0) in vec4 ring; // x, z, radius, team
out vec4 vColour;

const uint SEGMENTS = uint(SCENE_RING_SEGMENTS);
const float INNER = float(SCENE_RING_INNER);
const float LIFT = float(SCENE_RING_LIFT);

void main() {
  const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(0, 1), uvec2(1, 0), uvec2(1, 1), uvec2(0, 1));
  uint index = uint(gl_VertexID);
  uvec2 c = corners[index % 6u];
  uint segment = index / 6u + c.x;
  float angle = float(segment % SEGMENTS) / float(SEGMENTS) * 6.2831853;
  float r = ring.z * (c.y == 1u ? 1.0 : INNER);
  float x = ring.x + cos(angle) * r;
  float z = ring.y + sin(angle) * r;
  gl_Position = clipOf(vec3(x, groundAt(x, z) + LIFT, z));
  vColour = vec4(texelFetch(teams, ivec2(int(uint(ring.w) % 256u), 0), 0).rgb, 0.9);
}
