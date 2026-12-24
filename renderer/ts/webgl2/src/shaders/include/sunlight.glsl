// How much of the sunlight reaches a point (webgpu's include/sunlight.wgsl).
#include "ground-shade.glsl"

uniform highp sampler2DShadow shadowMap;

float shadowRead(vec2 uv, float depth) {
  return texture(shadowMap, vec3(uv, depth));
}

float fourReads(vec2 uv, float depth, float near) {
  return shadowRead(uv + vec2(-near, -near), depth) + shadowRead(uv + vec2(near, -near), depth)
    + shadowRead(uv + vec2(-near, near), depth) + shadowRead(uv + near, depth);
}

#ifdef LOOKS
uniform sampler2D shadowDepths;  // the same map, its depths as they are
uniform usampler2D shadowRange; // shadow-around.frag: the least and greatest depth around a place, of 65535

const float SUN_WIDTH = 0.02;
const float WIDEST = 6.0;
const int SEARCHED = 16;
const int TAPS = 12;
const float NARROW = 1.4;
const float SEARCHABLE = float(SCENE_SHADOW_TILE * SCENE_SHADOW_TILES_AROUND);

// Place i of n spread evenly over a disc of radius 1 (WebGPU's map is upside down to GL's).
vec2 spiral(int i, int n) {
  float angle = float(i) * 2.399963;
  return vec2(cos(angle), -sin(angle)) * sqrt((float(i) + 0.5) / float(n));
}

vec2 depthsAround(vec2 uv) {
  vec2 at = clamp(uv, vec2(0.0), vec2(0.99999)) * vec2(textureSize(shadowRange, 0));
  return vec2(texelFetch(shadowRange, ivec2(at), 0).xy) / 65535.0;
}

// What shades a point: how far it is on average, in depth, and in what share of the places looked at.
vec2 castersAround(vec2 uv, float depth, float reach) {
  float size = 1.0 / frame.shadowLook.w;
  float sum = 0.0;
  float found = 0.0;
  for (int i = 0; i < SEARCHED; i++) {
    ivec2 at = ivec2(clamp(uv + spiral(i, SEARCHED) * reach, vec2(0.0), vec2(0.99999)) * size);
    float there = texelFetch(shadowDepths, at, 0).r;
    if (there < depth) {
      sum += depth - there;
      found += 1.0;
    }
  }
  return vec2(sum / max(found, 1.0), found / float(SEARCHED));
}

float softEdge(vec2 uv, float depth) {
  float elmo = 0.5 * length(vec3(frame.shadow[0].x, frame.shadow[1].x, frame.shadow[2].x)); // in uv
  float deep = length(vec3(frame.shadow[0].z, frame.shadow[1].z, frame.shadow[2].z)); // an elmo in depth
  float texel = frame.shadowLook.w;
  vec2 range = depthsAround(uv);
  if (depth <= range.x) return 1.0;
  if (depth > range.y) return 0.0;
  vec2 casters = castersAround(uv, depth, clamp(WIDEST * elmo, 2.0 * texel, SEARCHABLE * texel));
  if (casters.y == 0.0 || casters.y == 1.0) return 1.0 - casters.y;
  float wide = min(casters.x / deep * SUN_WIDTH, WIDEST) * elmo;
  if (wide < NARROW * texel) return fourReads(uv, depth, 0.7 * max(wide, texel)) / 4.0;
  float lit = 0.0;
  for (int i = 0; i < TAPS; i++) lit += shadowRead(uv + spiral(i, TAPS) * wide, depth);
  return lit / float(TAPS);
}
#endif

float shadowEdge(vec2 uv, float depth) {
#ifdef LOOKS
  if (look(LOOK_SHADOWS)) return softEdge(uv, depth);
#endif
  return fourReads(uv, depth, frame.shadowLook.w * 0.75) / 4.0;
}

float sunlightAt(vec3 world, vec3 normal) {
  vec4 shadows = frame.shadowLook;
  if (shadows.x == 0.0) return 1.0;
  if (look(LOOK_SHADOWS) && dot(normal, frame.sun.xyz) <= 0.0) return 1.0 - shadows.y; // in its own shadow
  vec3 at = (frame.shadow * vec4(world + normal * shadows.z, 1.0)).xyz;
  float lit = shadowEdge(0.5 + 0.5 * at.xy, at.z); // the map's first row is GL's lowest
  float reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0);
  return mix(1.0, min(mix(1.0, lit, reached), sunOverHills(world)), shadows.y);
}
