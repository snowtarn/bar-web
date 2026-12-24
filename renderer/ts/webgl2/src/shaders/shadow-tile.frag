// The least and the greatest depth of a tile of the shadow map (webgpu's shadow-range.wgsl fsTile).
#include "include/precision.glsl"

uniform sampler2D shadowDepths;
out uvec4 range;

void main() {
  ivec2 first = ivec2(gl_FragCoord.xy) * SCENE_SHADOW_TILE;
  vec2 found = vec2(1.0, 0.0);
  for (int y = 0; y < SCENE_SHADOW_TILE; y++)
    for (int x = 0; x < SCENE_SHADOW_TILE; x++) {
      float depth = texelFetch(shadowDepths, first + ivec2(x, y), 0).r;
      found = vec2(min(found.x, depth), max(found.y, depth));
    }
  range = uvec4(uvec2(found * 65535.0 + 0.5), 0u, 0u);
}
