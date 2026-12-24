// Ground plates (webgpu's ground-plate.wgsl), from three vec4 attributes (scene's ground-plates.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/plate-at.glsl"

layout(location = 0) in vec4 place; // the building's x, y, z, how opaque the plate is
layout(location = 1) in vec4 sides; // the direction of its x axis on the ground, its half sizes x and z
layout(location = 2) in vec4 rect;  // its texture: u0, u1, v0, v1
out vec2 vUv;
flat out float vAlpha;

void main() {
  vec2 corner = plateCorner(gl_VertexID, SCENE_BUILDING_PLATE_CELLS);
  gl_Position = plateAt(place.xyz, sides, corner);
  vUv = mix(rect.xw, rect.yz, corner * 0.5 + 0.5);
  vAlpha = place.w;
}
