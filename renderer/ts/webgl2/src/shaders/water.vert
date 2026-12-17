// One plane at height 0 over the map, and with the endless ocean a square around
// its disc; its premultiplied colour blended over what is below (webgpu's water.wgsl).
#include "include/vertex.glsl"
#include "include/ocean.glsl"

out vec2 vWorld;

void main() {
  const vec2 corners[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 0), vec2(1, 1), vec2(0, 1));
  vec3 disc = ocean();
  vec2 world = corners[gl_VertexID] * mapSize();
  if (outsideHas(OUTSIDE_ENDLESS_OCEAN)) world = disc.xy + (corners[gl_VertexID] * 2.0 - 1.0) * disc.z;
  gl_Position = clipOf(vec3(world.x, 0.0, world.y));
  vWorld = world;
}
