// Bursts of sparks and of EMP lightning (webgpu's sparks.wgsl vs), from two vec4 attributes
// (scene's sparks.ts).
#include "include/vertex.glsl"

layout(location = 0) in vec4 placeReach;
layout(location = 1) in vec4 state; // age, seed, lightning, strength
out float vAcross;
flat out vec2 vLight;

const float EDGE = 7.0;
const float TAIL = 0.45;
const float FALL = 0.35;
const float JAGGED = 0.13;

float random(uint n) {
  uint x = n;
  x = (x ^ (x >> 16u)) * 0x7feb352du;
  x = (x ^ (x >> 15u)) * 0x846ca68bu;
  return float((x ^ (x >> 16u)) >> 8u) / 16777216.0;
}

vec3 random3(uint n) {
  return vec3(random(n), random(n + 1u), random(n + 2u)) * 2.0 - 1.0;
}

vec3 joint(vec3 way, float t, uint n) {
  float reach = placeReach.w;
  if (state.z > 0.5) return way * t + random3(n) * reach * JAGGED * min(t * 2.0, 1.0);
  float head = 1.0 - (1.0 - state.x) * (1.0 - state.x);
  float at = mix(max(head - TAIL, 0.0), head, t);
  return way * at - vec3(0.0, reach * FALL * at * at, 0.0);
}

void main() {
  int c = gl_VertexID % 6;
  int piece = (gl_VertexID / 6) % SCENE_SPARK_PIECES;
  int streak = gl_VertexID / 6 / SCENE_SPARK_PIECES;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  float far = c == 1 || c == 2 || c == 4 ? 1.0 : 0.0;
  float age = state.x;
  float lightning = state.z;
  float reach = placeReach.w;
  uint n = uint(state.y * 65536.0) * 256u + uint(streak) * 32u;
  vec3 eye = frame.eye.xyz - placeReach.xyz;
  float away = length(eye);
  vec3 out3 = normalize(random3(n) + vec3(0.0, 0.6, 0.0) + eye / away * 0.5);
  vec3 way = out3 * reach * (0.5 + 0.5 * random(n + 3u));
  float pieces = float(SCENE_SPARK_PIECES);
  vec3 start = joint(way, float(piece) / pieces, n + 4u + uint(piece) * 3u);
  vec3 end = joint(way, float(piece + 1) / pieces, n + 7u + uint(piece) * 3u);
  float t = (float(piece) + far) / pieces;
  float width = mix(min(reach * 0.035, 0.9) * t, reach * 0.024 * (1.0 - 0.7 * t), lightning) * 0.5;
  float least = 0.6 * away / frame.viewport.w;
  float drawn = max(width, least);
  vec3 right = normalize(cross(end - start, eye) + vec3(1e-4, 0.0, 0.0));
  vec3 world = placeReach.xyz + mix(start, end, far) + right * side * drawn * EDGE;
  float flicker = mix(1.0, step(0.25, random(n + 28u + uint(age * 4.0))), lightning);
  gl_Position = clipOf(world);
  vAcross = side;
  vLight = vec2(state.w * (1.0 - age * age) * flicker * width / drawn, lightning);
}
