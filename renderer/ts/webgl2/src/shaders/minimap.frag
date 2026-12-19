// The minimap's picture with the water and the fog (webgpu's minimap.wgsl fsMap).
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/sea-floor.glsl"
#include "include/minimap.glsl"
#include "include/fog-shade.glsl"

uniform sampler2D mapTexture;
in vec2 vUv;

void main() {
  vec2 world = vUv * minimap.map.xy;
  vec3 picture = texture(mapTexture, vUv).rgb;
  vec3 c = picture * seaFloor(vec3(1.0), 1.0, terrainAt(world.x, world.y));
  fragColour = vec4(fogged(c, world), 1.0);
}
