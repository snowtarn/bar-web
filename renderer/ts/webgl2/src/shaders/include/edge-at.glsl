// The map beyond its edges (webgpu's include/edge-at.wgsl). Needs terrain-at.glsl.

vec2 mirroredOnMap(vec2 world) {
  vec2 size = mapSize();
  return size - abs(size - abs(world));
}

vec2 outsideMap(vec2 world) {
  return max(max(-world, world - mapSize()), vec2(0.0));
}

float extendedHeight(vec2 world) {
  vec2 s = mirroredOnMap(world);
  vec2 bend = outsideMap(world) / float(SCENE_EDGE_BEND);
  return terrainAt(s.x, s.y) - dot(bend, bend);
}

float edgeAlpha(vec2 world) {
  vec2 r = outsideMap(world) / mapSize();
  return clamp(1.0 + 6.0 * (0.18 - dot(r, r)), 0.0, 1.0);
}
