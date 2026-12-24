// The light map's lights (webgpu's light.wgsl vs), from lights.ts LIGHT_FLOATS as three vec4 attributes.
#include "include/vertex.glsl"

layout(location = 0) in vec4 startRadius;
layout(location = 1) in vec4 endStrength;
layout(location = 2) in vec4 colourStrength;
out vec2 vGround;
flat out vec4 vStart;
flat out vec4 vEnd;
flat out vec4 vColour;

const vec2 CORNERS[6] = vec2[6](vec2(0, -1), vec2(1, -1), vec2(0, 1), vec2(0, 1), vec2(1, -1), vec2(1, 1));

void main() {
  vec2 line = endStrength.xz - startRadius.xz;
  float reach = length(line);
  vec2 along = reach > 1e-3 ? line / reach : vec2(1.0, 0.0);
  vec2 side = vec2(-along.y, along.x);
  vec2 corner = CORNERS[gl_VertexID];
  float radius = startRadius.w * (look(LOOK_GLOW) ? 1.6 : 1.0);
  vGround = mix(startRadius.xz - along * radius, endStrength.xz + along * radius, corner.x) + side * corner.y * radius;
  vStart = vec4(startRadius.xyz, radius);
  vEnd = endStrength;
  vColour = colourStrength;
  gl_Position = vec4((vGround - frame.lights.xy) * frame.lights.zw, 0.0, 1.0); // z upwards: the map's first row is GL's lowest
}
