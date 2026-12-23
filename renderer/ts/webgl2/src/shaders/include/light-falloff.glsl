// How a light weakens over its radius (webgpu's include/light-falloff.wgsl).
float lightFalloff(float share) {
  float near = clamp(1.0 - share, 0.0, 1.0);
  float near2 = near * near;
  return min(mix(near2 * sqrt(near), near2 * (3.0 - 2.0 * near), 0.17) * (1.0 + 0.22 * near2), 1.0);
}
