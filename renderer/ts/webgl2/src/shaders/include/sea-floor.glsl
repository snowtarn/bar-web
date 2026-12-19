// The ground's shade under water (webgpu's include/sea-floor.wgsl).
const float SMF_INTENSITY_MULT = 210.0 / 256.0 + 1.0 / 256.0 - 1.0 / 2048.0 - 1.0 / 4096.0;
const float SHALLOW_DEPTH = 10.0;
vec3 seaFloor(vec3 shade, float light, float y) {
  if (frame.water.w < 0.5 || y >= 0.0) return shade;
  float depth = -y;
  vec3 water = max(frame.waterMin.rgb, frame.waterBase.rgb - frame.waterAbsorb.rgb * min(depth, 1023.0));
  float sun = min(light * 2.0 + 0.4, 1.0);
  return mix(shade, water * SMF_INTENSITY_MULT * sun, min(depth / SHALLOW_DEPTH, 1.0));
}
