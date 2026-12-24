// Large explosions and launch clouds (webgpu's cloud.wgsl): each particle worked
// out on the CPU (clouds.ts) is a square facing the camera
// or lying flat at its height, its shape standing in for BAR's particle textures, its colour
// premultiplied (rgb added, alpha hides what is behind).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"
#include "include/nearer.glsl"
#include "include/cloud-looks-vertex.glsl"

layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
#ifdef LOOKS
layout(location = 4) in vec2 streak; // a spark's or a jet's: its streak's y and z (its x in seed)
#endif
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
out vec3 vWorld;

const uint SHAPE_FLAT = 0x100u;

#ifdef LOOKS
const uint SHAPE_SPARK = 8u;
const uint SHAPE_JET = 12u;
const uint SHAPE_CLOD = 13u;
const uint SHAPE_CHIP = 14u;

// Across a ribbon along `way`, for the eye.
vec3 acrossRibbon(vec3 way) {
  vec3 across = cross(way, frame.eye.xyz - positionSize.xyz);
  return dot(across, across) > 1e-6 ? normalize(across) : vec3(1.0, 0.0, 0.0);
}

// Corner (sx, sy) of a spark: a ribbon along its streak, at least a pixel wide.
vec3 sparkCorner(float sx, float sy) {
  vec3 way = vec3(seed, streak);
  vec3 p = positionSize.xyz;
  float halfWidth = max(min(positionSize.w, 1.4), 0.8 * distance(frame.eye.xyz, p) / frame.viewport.w);
  return p - way * (0.5 - 0.5 * sy) + acrossRibbon(way) * sx * halfWidth;
}

// Corner (sx, sy) of a jet: a ribbon from where it was thrown from (sy -1) to a little beyond its place.
vec3 jetCorner(float sx, float sy) {
  vec3 way = vec3(seed, streak) + vec3(0.0, 0.1, 0.0);
  float size = positionSize.w;
  vec3 end = positionSize.xyz + normalize(way) * size * 0.6;
  return end - (way + normalize(way) * size) * (0.5 - 0.5 * sy) + acrossRibbon(way) * sx * size;
}

// The corner of a shape only the looks have, in place of the one there.
void lookCorner(float sx, float sy, vec3 right, vec3 up) {
  float size = positionSize.w;
  if (shape == SHAPE_SPARK || shape == SHAPE_JET) {
    vWorld = shape == SHAPE_SPARK ? sparkCorner(sx, sy) : jetCorner(sx, sy);
    gl_Position = clipNearer(vWorld, size);
  }
  if (shape != SHAPE_CLOD && shape != SHAPE_CHIP) return;
  float least = 1.1 * distance(frame.eye.xyz, positionSize.xyz) / frame.viewport.w; // a pixel
  vWorld = positionSize.xyz + (right * sx + up * sy) * max(size, least);
  gl_Position = clipOf(vWorld);
}
#endif

void main() {
  int c = gl_VertexID % 6;
  float sx = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  float sy = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
  vec3 p = positionSize.xyz;
  float size = positionSize.w;
  vec3 toEye = normalize(frame.eye.xyz - p);
  vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
  right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
  vec3 up = cross(toEye, right);
  float above = p.y - groundAt(p.x, p.z);
  if ((shape & SHAPE_FLAT) != 0u) {
    vWorld = p + vec3(sx, 0.0, sy) * size;
    gl_Position = clipOf(vWorld);
  } else {
    vWorld = p + (right * sx + up * sy) * size;
    gl_Position = clipNearer(vWorld, clearOfGround(sy, size, above, toEye.y));
  }
  vColour = colour;
  vLocal = vec2(sx, sy);
  vShape = shape;
  vSeed = seed;
#ifdef LOOKS
  vSun = vec3(dot(frame.sun.xyz, right), dot(frame.sun.xyz, up), dot(frame.sun.xyz, toEye));
  vGround = groundPicture(p);
  if (shape == SHAPE_JET) vSeed = colour.b;
  lookCorner(sx, sy, right, up);
#endif
}
