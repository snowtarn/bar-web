// The foam and spray at the water's surface (webgpu's water-particle.wgsl vs), from the scene's
// water-particles.ts.
#include "include/vertex.glsl"

layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;  // the shape, how it lies, whether its axis points down
layout(location = 3) in vec3 seedAxis; // the seed, x and z of the square's first side
out vec4 vColour;
out vec2 vLocal;
out float vEmerged; // 0 at the surface, 1 well over it
flat out uint vShape;
flat out float vSeed;

const uint LIE_FLAT = 1u;
const uint LIE_ALONG = 2u;
const uint AXIS_DOWN = 0x40u;
// Spray fades in over this share of its half width above the surface: no line where they cross.
const float EMERGES = 0.4;

vec3 unitOr(vec3 v, vec3 otherwise) {
  return dot(v, v) > 1e-6 ? normalize(v) : otherwise;
}

void main() {
  int i = gl_VertexID;
  float sx = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
  float sy = i == 1 || i == 2 || i == 4 ? 1.0 : -1.0;
  uint lie = (shape >> 4u) & 3u;
  vec2 a = seedAxis.yz;
  float level = sqrt(max(1.0 - dot(a, a), 0.0));
  vec3 axis = vec3(a.x, (shape & AXIS_DOWN) != 0u ? -level : level, a.y);
  vec3 toEye = normalize(frame.eye.xyz - positionSize.xyz);
  vec3 right = axis;
  vec3 up = vec3(-axis.z, 0.0, axis.x);
  if (lie == LIE_ALONG) {
    up = unitOr(cross(toEye, axis), vec3(0.0, 0.0, 1.0));
    right = cross(up, toEye);
  } else if (lie != LIE_FLAT) {
    right = unitOr(cross(vec3(0.0, 1.0, 0.0), toEye), vec3(1.0, 0.0, 0.0));
    up = cross(toEye, right);
  }
  vec3 at = positionSize.xyz + (right * sx + up * sy) * positionSize.w;
  gl_Position = clipOf(at);
  vColour = colour;
  vLocal = vec2(sx, sy);
  vEmerged = lie == LIE_FLAT ? 1.0 : at.y / (EMERGES * positionSize.w);
  vShape = shape & 0xfu;
  vSeed = seedAxis.x;
}
