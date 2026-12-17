// The map beyond its edges (webgpu's edge.wgsl): eight mirrored copies around the
// map, a grid of EDGE_CELLS cells a side each, one instance a copy.
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"

out vec2 vWorld;
out float vHeight;

// webgpu's edge.wgsl copyOffset.
ivec2 copyOffset(int k) {
  int i = k >= 4 ? k + 1 : k;
  return ivec2(i % 3, i / 3) - 1;
}

// webgpu's edge.wgsl copyAxis.
float copyAxis(float t, int offset, float size) {
  float out_ = t * size * float(SCENE_EDGE_BAND);
  if (offset < 0) return -out_;
  if (offset > 0) return size + out_;
  return t * size;
}

void main() {
  const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
  int n = SCENE_EDGE_CELLS;
  int quad = gl_VertexID / 6;
  vec2 t = vec2(ivec2(quad % n, quad / n) + corners[gl_VertexID % 6]) / float(n);
  ivec2 offset = copyOffset(gl_InstanceID);
  vec2 size = mapSize();
  vec2 world = vec2(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
  vHeight = extendedHeight(world);
  vWorld = world;
  gl_Position = clipOf(vec3(world.x, vHeight, world.y));
}
