// The camera's outline: four lines a CSS pixel wide between the corners.
#include "include/vertex.glsl"
#include "include/minimap.glsl"

vec2 outlineCorner(int k) {
  vec4 pair = minimap.corners[(k % 4) / 2];
  return k % 2 == 1 ? pair.zw : pair.xy;
}

void main() {
  vec2 a = toMinimap(outlineCorner(gl_InstanceID));
  vec2 b = toMinimap(outlineCorner(gl_InstanceID + 1));
  vec2 along = b - a;
  float span = max(length(along), 1e-6);
  vec2 normal = vec2(-along.y, along.x) / span;
  vec2 q = QUAD[gl_VertexID];
  gl_Position = minimapClip(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}
