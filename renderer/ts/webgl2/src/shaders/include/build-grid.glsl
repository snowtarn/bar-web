// What moves on a unit under construction (webgpu's include/build-grid.wgsl).

const float GRID = 8.0; // elmos

float unfinished(float built) {
  return smoothstep(0.0, 0.05, 1.0 - built);
}

float gridLine(vec3 place, vec3 perPixel) {
  vec3 away = abs(fract(place / GRID - 0.5) - 0.5) * GRID / max(perPixel, vec3(1e-4));
  vec3 lines = (1.0 - away) * step(vec3(1e-3), perPixel);
  float seen = smoothstep(-0.5, 1.0, 1.0 / max(dot(perPixel, vec3(1.0)), 1e-4));
  return clamp(max(max(lines.x, lines.y), lines.z), 0.0, 1.0) * seen;
}

vec4 wavering(vec4 levels, vec3 place, float built) {
  if (!effect(FX_UNIT_STATE_NOISE)) return levels;
  float still = spaceNoise(place * 0.1) * 2.0 - 1.0;
  float moving = spaceNoise(place * 0.05 + 31.0) * 2.0 - 1.0;
  float noise = still + moving * sin(frame.shots.x * 0.042342);
  return mix(levels, vec4(noise), 0.05 * unfinished(built));
}
