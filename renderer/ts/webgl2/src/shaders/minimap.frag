// The minimap's picture with the fog (webgpu's minimap.wgsl).
#include "include/fragment.glsl"
#include "include/minimap.glsl"
#include "include/fog-shade.glsl"

uniform sampler2D mapTexture;
in vec2 vUv;

void main() {
  vec3 c = texture(mapTexture, vUv).rgb;
  fragColour = vec4(fogged(c, vUv * minimap.map.xy), 1.0);
}
