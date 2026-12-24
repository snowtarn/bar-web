// The dirty soil at the walls of buildings (webgpu's ground-contact.wgsl), from three vec4 attributes
// (scene's unit-contacts.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/plate-at.glsl"

layout(location = 0) in vec4 place; // the building's x, y, z, how opaque it is
layout(location = 1) in vec4 sides; // the direction of its x axis on the ground, the plate's half sizes x and z
out vec2 vWorld;
flat out int vContact;
flat out float vStrength;

void main() {
  vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
  vec2 at = corner * sides.zw;
  gl_Position = plateAt(place.xyz, sides, corner);
  vWorld = place.xz + sides.xy * at.x + vec2(-sides.y, sides.x) * at.y;
  vContact = gl_InstanceID;
  vStrength = 1.0 - smoothstep(6.0, 16.0, abs(place.y - terrainAt(place.x, place.z))); // none under what floats
}
