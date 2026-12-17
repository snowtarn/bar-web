// The selected units' order lines (order-lines.ts segments), by their x and z.
#include "include/vertex.glsl"
#include "include/minimap.glsl"

layout(location = 0) in vec4 a;
layout(location = 1) in vec4 b;
layout(location = 2) in vec4 colour;
out vec4 vColour;

void main() {
  vec2 p = toMinimap(a.xz);
  vec2 q = toMinimap(b.xz);
  vec2 along = q - p;
  float span = max(length(along), 1e-6);
  vec2 normal = vec2(-along.y, along.x) / span;
  vec2 c = QUAD[gl_VertexID];
  gl_Position = minimapClip(p + along * c.x + normal * (c.y - 0.5) * minimap.map.z);
  vColour = vec4(colour.rgb, 0.9);
}
