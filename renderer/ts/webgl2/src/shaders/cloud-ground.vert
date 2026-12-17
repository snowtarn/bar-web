// Large explosions and launch clouds lying on the ground (webgpu's cloud.wgsl).
//
// A particle on the ground: a grid of GROUND_CELLS x GROUND_CELLS cells over
// its square, each corner at the ground's height there.
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;

const uint GROUND_CELLS = uint(SCENE_GROUND_CELLS);
const float GROUND_LIFT = 2.0;

void main() {
  const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(1, 1), uvec2(0, 0), uvec2(1, 1), uvec2(0, 1));
  uint index = uint(gl_VertexID);
  uint k = index / 6u;
  uvec2 c = corners[index % 6u] + uvec2(k % GROUND_CELLS, k / GROUND_CELLS);
  vec2 local = vec2(c) / float(GROUND_CELLS) * 2.0 - 1.0;
  float x = positionSize.x + local.x * positionSize.w;
  float z = positionSize.z + local.y * positionSize.w;
  gl_Position = clipOf(vec3(x, groundAt(x, z) + GROUND_LIFT, z));
  vColour = colour;
  vLocal = local;
  vShape = shape & 0xffu;
  vSeed = seed;
}
