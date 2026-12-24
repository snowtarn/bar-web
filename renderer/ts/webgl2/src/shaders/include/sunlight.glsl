// How much of the sunlight reaches a point (webgpu's include/sunlight.wgsl).
#include "ground-shade.glsl"

uniform highp sampler2DShadow shadowMap;

float sunlightAt(vec3 world, vec3 normal) {
  vec4 shadows = frame.shadowLook;
  if (shadows.x == 0.0) return 1.0;
  vec3 at = (frame.shadow * vec4(world + normal * shadows.z, 1.0)).xyz;
  vec2 uv = 0.5 + 0.5 * at.xy; // the map's first row is GL's lowest
  float near = shadows.w * 0.75;
  float lit = texture(shadowMap, vec3(uv + vec2(-near, -near), at.z)) + texture(shadowMap, vec3(uv + vec2(near, -near), at.z))
    + texture(shadowMap, vec3(uv + vec2(-near, near), at.z)) + texture(shadowMap, vec3(uv + near, at.z));
  float reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0);
  return mix(1.0, min(mix(1.0, lit / 4.0, reached), sunOverHills(world)), shadows.y);
}
