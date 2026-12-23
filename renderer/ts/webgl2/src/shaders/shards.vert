// Pieces of metal that fly from units and buildings that die (webgpu's shards.wgsl vs), from two vec4 attributes
// (scene's shards.ts).
#include "include/vertex.glsl"

layout(location = 0) in vec4 placeSize;
layout(location = 1) in vec4 state; // turn, seed, heat, unused
out vec3 vWorld;
flat out vec3 vColour;

const float FLAT = 0.45;
const vec3 HOT = vec3(1.7, 0.62, 0.1);
const vec3 CORNERS[4] = vec3[4](vec3(1.0, 1.0, 1.0), vec3(1.0, -1.0, -1.0), vec3(-1.0, 1.0, -1.0), vec3(-1.0, -1.0, 1.0));

float some(float seed, float k) {
  return fract(seed * (91.7 + k * 37.3) + k * 0.371);
}

vec3 corner(float seed, int c) {
  float k = float(c) * 3.0;
  vec3 uneven = vec3(some(seed, k), some(seed, k + 1.0), some(seed, k + 2.0)) * 0.8 + 0.3;
  return CORNERS[c] * uneven * vec3(1.0, FLAT, 0.7);
}

void main() {
  float seed = state.y;
  int face = gl_VertexID / 3;
  vec3 a = corner(seed, (face + 1) % 4);
  vec3 b = corner(seed, (face + 2) % 4);
  vec3 c = corner(seed, (face + 3) % 4);
  vec3 axis = normalize(vec3(some(seed, 13.0), some(seed, 14.0), some(seed, 15.0)) - 0.5 + vec3(0.0, 0.01, 0.0));
  float turned = state.x * 0.5 + seed * 3.0;
  vec4 q = vec4(axis * sin(turned), cos(turned));
  vec3 across = cross(b - a, c - a);
  vec3 n = rotateBy(q, normalize(across * sign(dot(across, a))));
  int which = gl_VertexID % 3;
  vec3 at = which == 0 ? a : which == 1 ? b : c;
  vWorld = placeSize.xyz + rotateBy(q, at) * placeSize.w;
  gl_Position = clipOf(vWorld);
  vec3 steel = vec3(0.32, 0.33, 0.35) * (0.6 + 0.8 * some(seed, 16.0));
  vec3 v = normalize(frame.eye.xyz - placeSize.xyz);
  float glint = pow(max(dot(n, normalize(v + frame.sun.xyz)), 0.0), 12.0);
  vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(dot(n, frame.sun.xyz), 0.0);
  vec3 cold = steel * light + frame.modelDiffuse.rgb * glint * 0.3;
  vColour = cold * (1.0 - state.z) + HOT * state.z * state.z * (0.35 + 0.65 * abs(dot(n, v)));
}
