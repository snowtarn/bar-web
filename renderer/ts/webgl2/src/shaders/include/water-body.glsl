// The water's own light over the ground below it (webgpu's include/water-depth.wgsl waterBody).
const float SHALLOW_WATER = 22.0;
const float DEEP_WATER = 45.0;

vec3 waterHue(float light) {
  vec3 base = frame.waterBase.rgb + 0.05;
  return base * light / max(dot(base, LUMA), 0.05);
}

vec3 waterBody(vec3 ground, float depth, float sunlight) {
  vec3 shallow = waterHue(0.38);
  vec3 deep = mix(waterHue(0.11), vec3(0.02, 0.10, 0.20) * dot(airColour(), LUMA) * 1.8, 0.55);
  vec3 body = mix(deep, shallow, exp(-depth / DEEP_WATER)) * (0.55 + 0.45 * sunlight);
  return mix(ground, body, 0.72 * (1.0 - exp(-depth / SHALLOW_WATER)));
}
