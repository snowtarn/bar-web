// Unit icons (webgpu's icon.wgsl), from two vec4 attributes (unit-batches.ts ICON_FLOATS).
//
// A square around the unit's middle, sampled from its cell of the icon atlas
// and tinted with its team colour (a selected unit's nearly white), with the icon's alpha.
#include "include/vertex.glsl"

uniform sampler2D teams;
layout(location = 0) in vec4 place; // x y z team
layout(location = 1) in vec4 drawn; // half size (pixels), alpha, cell, selected
out vec2 vUv;
out vec4 vColour;
flat out uint vTeam;
flat out vec3 vCell; // its column and row, and how far inside it to sample

const float ATLAS_CELLS = float(SCENE_ATLAS_CELLS);
const float CELL = float(SCENE_CELL);
const float SELECTED_WHITE = 0.8; // as icon.wgsl
const vec2 CORNERS[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));

// As icon.wgsl's.
float inset(float pixels) {
  return 0.5 * exp2(ceil(log2(max(1.0, CELL / pixels)))) / CELL;
}

void main() {
  vec4 centre = frame.viewProjection * vec4(place.xyz, 1.0);
  vec2 corner = CORNERS[gl_VertexID];
  vec2 offset = corner * drawn.x * 2.0 / frame.viewport.xy;
  uint team = uint(place.w) % 256u;
  uint cell = uint(drawn.z);
  vec2 at = vec2(float(cell % uint(ATLAS_CELLS)), float(cell / uint(ATLAS_CELLS)));
  gl_Position = centre.w <= 0.0 ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
  vUv = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  vCell = vec3(at, inset(drawn.x * 2.0));
  vec3 colour = texelFetch(teams, ivec2(int(team), 0), 0).rgb;
  vColour = vec4(mix(colour, vec3(1.0), min(1.0, SELECTED_WHITE * drawn.w)), drawn.y);
  vTeam = team;
}
