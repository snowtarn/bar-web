// A plate on the ground (webgpu's include/plate-at.wgsl). Needs vertex.glsl, heights.glsl and
// terrain-at.glsl before it.
const float PLATE_LIFT = 1.0;

// Vertex `index` of a grid of SCENE_PLATE_CELLS cells a side, from -1 to 1.
vec2 plateCorner(int index) {
  const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
  int n = SCENE_PLATE_CELLS;
  int cell = index / 6;
  return vec2(ivec2(cell % n, cell / n) + corners[index % 6]) / float(n) * 2.0 - 1.0;
}

vec4 plateAt(vec3 place, vec4 sides, vec2 corner) {
  vec2 offset = corner * sides.zw;
  vec2 p = place.xz + sides.xy * offset.x + vec2(-sides.y, sides.x) * offset.y;
  float height = max(terrainAt(p.x, p.y), min(place.y, 0.0));
  return clipOf(vec3(p.x, height + PLATE_LIFT, p.y));
}
