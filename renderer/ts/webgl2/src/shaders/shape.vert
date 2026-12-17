// Boxes, markers and feature shapes (webgpu's unit.wgsl); features with FEATURES defined.
//
// A box per unit without a model, or a marker facing the screen when small
// (units only); a feature's shape: a tree a green cone, anything else a brown box.
#include "include/vertex.glsl"

uniform sampler2D defs; // per definition: half width, height, half length, shape (0 box, 1 tree)
layout(location = 0) in vec4 place; // x y z team
layout(location = 1) in vec4 turn;
layout(location = 2) in vec4 extra; // definition, marker only, fade of the model, build progress
out vec3 vNormal;
flat out uint vTeam;
flat out uint vMarker;
out vec2 vLocal;
flat out float vFade;
flat out uint vShape;
out vec3 vWorld;

const vec3 NORMALS[6] = vec3[6](vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 1, 0), vec3(0, -1, 0), vec3(0, 0, 1), vec3(0, 0, -1));
const int ORDER[6] = int[6](0, 1, 2, 0, 2, 3);
const uint TREE = 1u;

vec2 square(int c) {
  return vec2(c == 1 || c == 2 ? 1.0 : -1.0, c >= 2 ? 1.0 : -1.0);
}

vec3 corner(int f, int c) {
  vec3 n = NORMALS[f];
  vec3 u = (f == 2 || f == 3) ? vec3(0, 0, 1) : vec3(0, 1, 0);
  vec3 v = cross(n, u);
  vec2 q = square(c);
  return n + u * q.x + v * q.y;
}

vec4 markerVertex(int index, vec4 centre) {
  if (index >= 6) return HIDDEN;
  vec2 offset = square(ORDER[index]) * frame.viewport.z / frame.viewport.xy;
  return toGl(vec4(centre.xy + offset * centre.w, centre.z - 0.002 * centre.w, centre.w));
}

void main() {
  int index = gl_VertexID;
  vec4 def = tableTexel(defs, int(extra.x));
  vec3 size = def.xyz;
  vec4 centre = frame.viewProjection * vec4(place.xyz + rotateBy(turn, vec3(0.0, size.y * 0.5, 0.0)), 1.0);
  float extent = max(max(size.x, size.z), size.y * 0.5);
  float pixels = extent * frame.viewport.w / max(centre.w, 1e-3);
  vTeam = uint(place.w) % 256u;
  vFade = extra.z;
  vShape = uint(def.w);
#ifndef FEATURES
  if (extra.y == 1.0 || (frame.mode.z == 1u && pixels < frame.viewport.z * 0.5)) {
    gl_Position = markerVertex(index, centre);
    vNormal = vec3(0, 1, 0);
    vMarker = 1u;
    vLocal = square(ORDER[index % 6]);
    vWorld = place.xyz;
    return;
  }
#endif
  int face = index / 6;
  vec3 local = corner(face, ORDER[index % 6]);
  if (vShape == TREE && local.y > 0.0) local = vec3(0.0, local.y, 0.0); // a cone (a pyramid)
  vec3 scaled = vec3(size.x, size.y * 0.5, size.z) * local + vec3(0.0, size.y * 0.5, 0.0);
  vWorld = place.xyz + rotateBy(turn, scaled);
  gl_Position = clipOf(vWorld);
  vNormal = rotateBy(turn, NORMALS[face]);
  vMarker = 0u;
  vLocal = vec2(0.0);
}
