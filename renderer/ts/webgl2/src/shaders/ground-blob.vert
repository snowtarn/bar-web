// The dark ground under wrecks (webgpu's ground-blob.wgsl), from three vec4 attributes (scene's wreck-plates.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/plate-at.glsl"

layout(location = 0) in vec4 place; // the wreck's x, y, z, how opaque the blob is
layout(location = 1) in vec4 sides; // the direction of its x axis on the ground, the plate's half sizes x and z
layout(location = 2) in vec4 shape; // the blob's half sizes x and z, how far it fades out beyond them, the wreck's height
out vec2 vAt;
flat out vec4 vShape;

void main() {
  vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
  gl_Position = plateAt(place.xyz, sides, corner);
  vAt = corner * sides.zw;
  // None over a wreck that lies under the ground, as heaps do where the ground rose.
  float height = shape.w;
  float sunk = terrainAt(place.x, place.z) - place.y;
  vShape = vec4(shape.xyz, place.w * (1.0 - smoothstep(height * 0.4, height * 0.8, sunk)));
}
