// What every vertex shader starts with: the shared declarations, then clip space.
#include "shared.glsl"

const vec4 HIDDEN = vec4(0.0, 0.0, -2.0, 1.0); // outside GL's clip volume: nothing drawn

// A clip position with WebGPU's depth (0..w) as GL's (-w..w).
vec4 toGl(vec4 p) {
  return vec4(p.xy, 2.0 * p.z - p.w, p.w);
}

vec4 clipOf(vec3 world) {
  return toGl(frame.viewProjection * vec4(world, 1.0));
}
