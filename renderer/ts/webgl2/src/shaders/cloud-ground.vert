// Large explosions and launch clouds lying on the ground (webgpu's cloud.wgsl).
//
// A particle on the ground: a grid of GROUND_CELLS x GROUND_CELLS cells (a small one:
// SMALL_GROUND_CELLS) over its square, each corner at the ground's height there (a flat one's above it, as far as at its middle), fading out
// on much higher or lower ground.
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"
#include "include/nearer.glsl"
#include "include/cloud-looks-vertex.glsl"

layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
out vec3 vWorld;

const uint GROUND_CELLS = uint(SCENE_GROUND_CELLS);
const uint SMALL_GROUND_CELLS = uint(SCENE_SMALL_GROUND_CELLS);
const float GROUND_LIFT = 2.0;
const float GROUND_NEARER = 0.35;
const float CLIMB = 0.08;
const float CLIMB_LEAST = 20.0;
const uint SHAPE_FLAT = 0x100u;

void main() {
  const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(1, 1), uvec2(0, 0), uvec2(1, 1), uvec2(0, 1));
  uint index = uint(gl_VertexID);
  float size = positionSize.w;
  uint cells = size <= float(SCENE_SMALL_ON_GROUND) ? SMALL_GROUND_CELLS : GROUND_CELLS;
  uint k = index / 6u;
  uvec2 c = corners[index % 6u] + uvec2(k % cells, k / cells);
  vec2 local = vec2(c) / float(cells) * 2.0 - 1.0;
  float x = positionSize.x + local.x * size;
  float z = positionSize.z + local.y * size;
  float ground = groundAt(x, z) + GROUND_LIFT;
  float climb = CLIMB_LEAST + CLIMB * size;
  float middle = groundAt(positionSize.x, positionSize.z) + GROUND_LIFT;
  float above = (shape & SHAPE_FLAT) != 0u ? max(positionSize.y - middle, 0.0) : 0.0;
  vWorld = vec3(x, ground + above, z);
  gl_Position = clipNearer(vWorld, GROUND_NEARER * size * 2.0 / float(cells));
  vColour = colour * (1.0 - smoothstep(climb, 2.0 * climb, abs(ground - middle)));
  vLocal = local;
  vShape = shape & 0xffu;
  vSeed = seed;
#ifdef LOOKS
  vSun = frame.sun.xyz;
  vGround = groundPicture(positionSize.xyz);
#endif
}
