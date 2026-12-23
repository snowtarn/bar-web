// The light map's two sums (webgpu's light.wgsl fs).
#include "include/shared.glsl"
#include "include/light-falloff.glsl"

in vec2 vGround;
flat in vec4 vStart;
flat in vec4 vEnd;
flat in vec4 vColour;
layout(location = 0) out vec4 colourSum;
layout(location = 1) out vec4 placeSum;

void main() {
  vec3 line = vEnd.xyz - vStart.xyz;
  float radius = vStart.w;
  float t = clamp(dot(vGround - vStart.xz, line.xz) / max(dot(line.xz, line.xz), 1e-3), 0.0, 1.0);
  vec3 nearest = vStart.xyz + line * t;
  vec2 towards = nearest.xz - vGround;
  vec3 colour = vColour.rgb * mix(vEnd.w, vColour.w, t) * lightFalloff(length(towards) / radius);
  float weight = dot(colour, LUMA);
  colourSum = vec4(colour, radius * weight);
  placeSum = vec4(towards.x, nearest.y, towards.y, 1.0) * weight;
}
