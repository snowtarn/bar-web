// How a light weakens over its radius (0 at it, 1 beyond), as BAR's deferred lights do
// (deferred_lights_gl4.frag.glsl).
fn lightFalloff(share: f32) -> f32 {
  let near = clamp(1.0 - share, 0.0, 1.0);
  let near2 = near * near;
  return min(mix(near2 * sqrt(near), near2 * (3.0 - 2.0 * near), 0.17) * (1.0 + 0.22 * near2), 1.0);
}
