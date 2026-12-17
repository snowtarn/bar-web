// Large explosions and launch clouds (webgpu's cloud.wgsl).
#include "include/fragment.glsl"

in vec4 vColour;
in vec2 vLocal;
flat in uint vShape;
flat in float vSeed;

const uint SHAPE_SMOKE = 0u;
const uint SHAPE_PUFF = 1u;
const uint SHAPE_FIRE = 2u;
const uint SHAPE_GLOW = 3u;
const uint SHAPE_FLASH = 4u;
const uint SHAPE_SOFT = 5u;
const uint SHAPE_FLARE = 6u;

float cell(vec2 i) {
  return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
}

// Smooth value noise, about 0..1.
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mix(cell(i), cell(i + vec2(1.0, 0.0)), u.x);
  float b = mix(cell(i + vec2(0.0, 1.0)), cell(i + vec2(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}

// What a particle's texture gives at distance r from its middle (0..1, n a
// noise about 0..1): a factor on its colour (x) and on its alpha (y).
// The shapes whose textures are uneven (smoke, puffs, fire): they take a noise.
bool uneven(uint shape) {
  return shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_FIRE || shape == SHAPE_SOFT;
}

vec2 texel(uint shape, float r, float n) {
  float uneven = 0.6 + 0.8 * n;
  if (shape == SHAPE_SMOKE) {
    float a = (1.0 - smoothstep(0.35, 1.0, r)) * uneven;
    return vec2(0.3 * a, a);
  }
  if (shape == SHAPE_PUFF) {
    float a = 0.6 * (1.0 - smoothstep(0.0, 0.45, r)) * uneven;
    return vec2(a, a);
  }
  if (shape == SHAPE_FIRE) return vec2(0.95 * (1.0 - smoothstep(0.1, 0.75, r)) * uneven, 1.0 - smoothstep(0.55, 1.0, r));
  if (shape == SHAPE_GLOW) return vec2(0.85 * exp(-3.2 * r), 1.0 - smoothstep(0.7, 1.0, r));
  if (shape == SHAPE_FLASH) return vec2(1.0 - smoothstep(0.35, 0.92, r), 1.0);
  if (shape == SHAPE_FLARE) return vec2(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r) / 0.8);
  if (shape == SHAPE_SOFT) return vec2(0.55 * (1.0 - smoothstep(0.1, 0.75, r)), 0.95 * (1.0 - smoothstep(0.3, 0.8, r)) * uneven);
  float e = smoothstep(0.75, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
  return vec2(e, e);
}

void main() {
  float r = length(vLocal);
  if (r >= 1.0) discard;
  float n = 0.5; // the smooth shapes (glow, flash, flare, ring) need no noise
  if (uneven(vShape)) n = noise(vLocal * 2.5 + vSeed * 97.0) * 0.6 + noise(vLocal * 5.0 + vSeed * 41.0) * 0.4;
  vec2 t = texel(vShape, r, n);
  float a = vColour.a * t.y;
  if (a <= 0.002 && max(vColour.r, vColour.g) * t.x <= 0.002) discard;
  if (frame.mode.x == 1u) {
    if (t.y < 0.25 || vShape == SHAPE_SMOKE || vShape == SHAPE_PUFF || vShape == SHAPE_SOFT) discard;
    fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  fragColour = vec4(vColour.rgb * t.x, a);
}
