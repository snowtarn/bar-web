// A unit's square: larger the larger the unit (2 to 9 CSS pixels), a radar contact 2.
#include "include/vertex.glsl"
#include "include/minimap.glsl"

uniform sampler2D teams;
layout(location = 0) in vec4 dot_; // world x, z, radius, team + 256 kind
out vec2 vLocal;
flat out vec3 vColour;
flat out float vHollow;
flat out float vHalf;

const uint DOT_RADAR = 1u;
const uint DOT_GHOST = 2u;
const uint DOT_SELECTED = 3u;
const vec3 RADAR_COLOUR = vec3(0.75, 0.75, 0.75);

void main() {
  uint code = uint(dot_.w);
  uint kind = code / 256u;
  float ratio = minimap.map.z;
  float perElmo = minimap.rect.z / minimap.map.x;
  float size = clamp(dot_.z * 2.0 * perElmo, 2.0 * ratio, 9.0 * ratio);
  if (kind == DOT_RADAR) size = 2.0 * ratio;
  vec2 corner = QUAD[gl_VertexID] * 2.0 - 1.0;
  vHalf = size * 0.5;
  vLocal = corner * vHalf;
  gl_Position = minimapClip(toMinimap(dot_.xy) + vLocal);
  vColour = texelFetch(teams, ivec2(int(code % 256u), 0), 0).rgb;
  if (kind == DOT_RADAR) vColour = RADAR_COLOUR;
  if (kind == DOT_SELECTED) vColour = vec3(1.0);
  vHollow = kind == DOT_GHOST ? ratio : 0.0;
}
