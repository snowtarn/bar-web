// The ground under water with the water's light and foam over it (webgpu's include/water-depth.wgsl).
#include "cloud-noise.glsl"
#include "water-body.glsl"
const float FOAM_WIDTH = 46.0;

float foamAt(vec2 world, float shore, float footprint) {
  if (shore < 0.0 || shore > FOAM_WIDTH) return 0.0;
  float t = frame.waterFresnel.z;
  float broad = cloudNoise(world / 85.0 + 7.0);
  float middle = cloudNoise(world / 23.0 + vec2(t * 0.004, 0.0));
  vec2 turned = vec2(dot(world, vec2(0.8, 0.6)), dot(world, vec2(-0.6, 0.8)));
  float fine = cloudNoise(turned / 9.0 - vec2(0.0, t * 0.01));
  float finest = cloudNoise(turned.yx / 3.7 + vec2(t * 0.006, 0.0));
  float edge = 1.0 - smoothstep(0.0, 2.0 + 12.0 * broad, shore + 5.0 - 5.0 * (middle + finest));
  float phase = shore / 20.0 + t * 0.02 + broad * 1.4 + middle * 0.5;
  float off = 1.0 - shore / FOAM_WIDTH;
  float roll = 0.5 * pow(0.5 + 0.5 * cos(phase * 6.2832 * 0.8), 5.0) * off * off;
  float torn = smoothstep(0.36, 0.62, 0.4 * middle + 0.35 * fine + 0.25 * finest);
  return clamp(max(edge, roll) * torn, 0.0, 1.0) * mix(1.0, 0.7, smoothstep(1.0, 4.0, footprint));
}

vec3 inWater(vec3 ground, vec2 world, float depth, float slope, float footprint) {
  if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) return ground;
  float foam = foamAt(world, depth / max(slope, 0.02), footprint);
  return mix(waterBody(ground, depth, 1.0), vec3(0.80, 0.84, 0.86), 0.75 * foam);
}
