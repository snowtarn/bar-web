// Smooth noise, 0 to 1 (webgpu's include/clouds.wgsl).
float cloudCell(vec2 i) {
  vec2 q = fract(i * vec2(0.1031, 0.1137));
  vec2 r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x * 7.13);
}

float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mix(cloudCell(i), cloudCell(i + vec2(1.0, 0.0)), u.x);
  float b = mix(cloudCell(i + vec2(0.0, 1.0)), cloudCell(i + vec2(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
