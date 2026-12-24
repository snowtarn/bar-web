// The marks units leave on the ground (webgpu's ground-track.wgsl), from three vec4 attributes (scene's tracks.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/plate-at.glsl"

layout(location = 0) in vec4 place; // its middle, how much of it is left
layout(location = 1) in vec4 sides; // the direction across it on the ground, its half sizes across and along
layout(location = 2) in vec4 shape; // its half sizes, how far the unit had gone, FEET or bands
out vec2 vAt; // from its middle, elmos
out vec2 vWorld;
flat out vec4 vShape;
flat out float vStrength;

void main() {
  vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
  gl_Position = plateAt(place.xyz, sides, corner);
  vAt = corner * sides.zw;
  vWorld = place.xz + sides.xy * vAt.x + vec2(-sides.y, sides.x) * vAt.y;
  vShape = shape;
  vStrength = place.w;
}
