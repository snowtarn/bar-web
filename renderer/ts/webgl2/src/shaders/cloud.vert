// Large explosions and launch clouds (webgpu's cloud.wgsl): each particle worked
// out on the CPU (clouds.ts) is a square facing the camera
// or lying flat at its height, its shape standing in for BAR's particle textures, its colour
// premultiplied (rgb added, alpha hides what is behind).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"
#include "include/nearer.glsl"

layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
out vec3 vWorld;

const uint SHAPE_FLAT = 0x100u;

void main() {
  int c = gl_VertexID % 6;
  float sx = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  float sy = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
  vec3 p = positionSize.xyz;
  float size = positionSize.w;
  vec3 toEye = normalize(frame.eye.xyz - p);
  vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
  right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
  vec3 up = cross(toEye, right);
  float above = p.y - groundAt(p.x, p.z);
  if ((shape & SHAPE_FLAT) != 0u) {
    vWorld = p + vec3(sx, 0.0, sy) * size;
    gl_Position = clipOf(vWorld);
  } else {
    vWorld = p + (right * sx + up * sy) * size;
    gl_Position = clipNearer(vWorld, clearOfGround(sy, size, above, toEye.y));
  }
  vColour = colour;
  vLocal = vec2(sx, sy);
  vShape = shape;
  vSeed = seed;
}
