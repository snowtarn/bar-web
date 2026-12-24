// The least and the greatest depth of a tile of the shadow map and those around it (webgpu's
// shadow-range.wgsl fsAround).
#include "include/precision.glsl"

uniform usampler2D tiles;
out uvec4 range;

const int AROUND = SCENE_SHADOW_TILES_AROUND;

void main() {
  ivec2 last = textureSize(tiles, 0) - 1;
  uvec2 found = uvec2(65535u, 0u);
  for (int y = -AROUND; y <= AROUND; y++)
    for (int x = -AROUND; x <= AROUND; x++) {
      uvec2 tile = texelFetch(tiles, clamp(ivec2(gl_FragCoord.xy) + ivec2(x, y), ivec2(0), last), 0).xy;
      found = uvec2(min(found.x, tile.x), max(found.y, tile.y));
    }
  range = uvec4(found, 0u, 0u);
}
