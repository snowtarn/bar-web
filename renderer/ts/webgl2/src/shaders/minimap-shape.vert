// A minimap shape (minimap-shapes.ts; webgpu's minimap.wgsl vsShape): a quad over a disc's or a
// box's extent and its outline.
#include "include/vertex.glsl"
#include "include/minimap.glsl"

layout(location = 0) in vec4 geometry; // world x, z, half width, half depth
layout(location = 1) in vec4 fill;
layout(location = 2) in vec4 line;
layout(location = 3) in vec4 params; // kind, outline width in CSS pixels
out vec2 vLocal;
flat out vec2 vHalf;
flat out vec4 vFill;
flat out vec4 vLine;
flat out vec2 vParams; // kind, outline width in pixels

void main() {
  vec2 half_ = geometry.zw * minimap.rect.zw / minimap.map.xy;
  float width = params.y * minimap.map.z;
  vLocal = (QUAD[gl_VertexID] * 2.0 - 1.0) * (half_ + width);
  gl_Position = minimapClip(toMinimap(geometry.xy) + vLocal);
  vHalf = half_;
  vFill = fill;
  vLine = line;
  vParams = vec2(params.x, width);
}
