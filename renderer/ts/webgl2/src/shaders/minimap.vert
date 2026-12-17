// The minimap's picture with the fog (webgpu's minimap.wgsl).
#include "include/vertex.glsl"
#include "include/minimap.glsl"

out vec2 vUv;

void main() {
  vUv = QUAD[gl_VertexID];
  gl_Position = minimapClip(vUv * minimap.rect.zw);
}
