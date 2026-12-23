// The columns of light on commanders' wrecks (webgpu's wreck-beam.wgsl vs), from two vec4 attributes
// (scene's wreck-beams.ts).
#include "include/vertex.glsl"

layout(location = 0) in vec4 place;
layout(location = 1) in vec4 colour;
out vec2 vLocal;
flat out vec4 vColour;

const float RADIUS = 5.0;
const float HEIGHT = 500.0;
const float SUNK = 50.0;
const float FAR = 4500.0;
const float OPACITY = 0.5;

void main() {
  int i = gl_VertexID;
  float side = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
  float up = i == 1 || i == 2 || i == 4 ? 1.0 : 0.0;
  vec3 foot = place.xyz - vec3(0.0, SUNK, 0.0);
  vec3 eye = frame.eye.xyz - foot;
  float away = length(eye) / FAR;
  vec3 right = normalize(vec3(eye.z, 0.0, -eye.x) + vec3(1e-3, 0.0, 0.0));
  gl_Position = clipOf(foot + vec3(0.0, up * HEIGHT, 0.0) + right * side * RADIUS * clamp(away, 1.0, 2.5));
  vLocal = vec2(side, up);
  vColour = vec4(colour.rgb, OPACITY * clamp(away, 0.25, 1.1));
}
