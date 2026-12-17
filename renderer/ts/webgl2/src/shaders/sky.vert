// webgpu's sky.wgsl: a cube around the eye at the far plane.
#include "include/vertex.glsl"

out vec3 vDirection;

void main() {
  const uint faces[36] = uint[36](0u, 1u, 3u, 0u, 3u, 2u, 4u, 6u, 7u, 4u, 7u, 5u, 0u, 4u, 5u, 0u, 5u, 1u, 2u, 3u, 7u, 2u, 7u, 6u, 0u, 2u, 6u, 0u, 6u, 4u, 1u, 5u, 7u, 1u, 7u, 3u);
  uint c = faces[gl_VertexID];
  vec3 corner = vec3(float(c & 1u), float((c >> 1u) & 1u), float((c >> 2u) & 1u)) * 2.0 - 1.0;
  vec4 clip = frame.viewProjection * vec4(frame.eye.xyz + corner * 16.0, 1.0);
  gl_Position = clip.xyww; // at the far plane (GL depth 1), behind everything drawn
  vDirection = corner;
}
