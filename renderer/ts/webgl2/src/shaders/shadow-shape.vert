// Shadow shapes (webgpu's shadow-shape.wgsl), from two vec4 attributes (scene's shadow-shapes.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

layout(location = 0) in vec4 place; // the box's middle x, its underside's height, its middle z, how high it is
layout(location = 1) in vec4 sides; // the direction of its x axis on the ground, its half sizes x and z
out vec2 vLocal;
flat out vec2 vSweep;
flat out vec2 vHalf;
flat out float vGround; // how much shade: 0 for what flies

const float FILLED = 0.8;
const float SOFT = 4.0;
const float LIFT = 1.0;
const float HALO = 0.8;
const float HALO_DARKNESS = 1.35;

float leaning(float height) {
  return frame.shadowLook.x == 1.0 ? 0.0 : 0.45 * height;
}

// Vertex `index` of a grid of SHADOW_SHAPE_CELLS cells a side, from -1 to 1.
vec2 gridCorner(int index) {
  const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
  int n = SCENE_SHADOW_SHAPE_CELLS;
  int cell = index / 6;
  return vec2(ivec2(cell % n, cell / n) + corners[index % 6]) / float(n) * 2.0 - 1.0;
}

vec2 alongSides(vec2 v, vec2 x) {
  return vec2(dot(v, x), dot(v, vec2(-x.y, x.x)));
}

void main() {
  vec2 halfSize = sides.zw * FILLED;
  vec2 fall = -frame.sun.xz / max(frame.sun.y, float(SCENE_LOWEST_SUN)); // per elmo of height
  float above = max(place.y - groundAt(place.x, place.z), 0.0);
  vec2 sweep = look(LOOK_SHADOWS) ? vec2(0.0) : fall * place.w * FILLED / 2.0;
  vec2 middle = place.xz + fall * (look(LOOK_SHADOWS) ? leaning(place.w) : above) + sweep;
  vec2 along = dot(sweep, sweep) > 0.0 ? normalize(sweep) : vec2(1.0, 0.0);
  float reach = length(halfSize) * (look(LOOK_SHADOWS) ? 1.0 + HALO : 1.0) + SOFT;
  vec2 corner = gridCorner(gl_VertexID) * vec2(reach + length(sweep), reach);
  vec2 offset = along * corner.x + vec2(-along.y, along.x) * corner.y;
  vec2 p = middle + offset;
  gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + (look(LOOK_SHADOWS) ? LIFT + 0.08 * reach : LIFT), p.y));
  vLocal = alongSides(offset, sides.xy);
  vSweep = alongSides(sweep, sides.xy);
  vHalf = halfSize;
  vGround = HALO_DARKNESS * (1.0 - smoothstep(5.0, 30.0, above));
}
