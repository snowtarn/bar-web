// Smooth value noise, about 0..1, one hill a unit (webgpu's include/noise.wgsl).
float cell(vec2 i) {
  return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mix(cell(i), cell(i + vec2(1.0, 0.0)), u.x);
  float b = mix(cell(i + vec2(0.0, 1.0)), cell(i + vec2(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
