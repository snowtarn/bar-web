// webgpu's water.wgsl ocean: the endless ocean's middle (xy) and radius (z), in elmos.
vec3 ocean() {
  vec2 size = mapSize();
  return vec3(size * 0.5, float(SCENE_OCEAN_RADIUS) * min(size.x, size.y));
}
