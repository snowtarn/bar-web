// What a texture of BAR's water effects gives at p (-1..1 a side, x along the motion): a factor on a
// particle's colour (x) and on its alpha (y). The shapes are the scene's water-particles.ts WaterShape (webgpu's include/foam.wgsl).
const uint FOAM = 0u;
const uint LACE = 1u;
const uint PLUME = 2u;
const uint WAVE = 3u;
const uint STREAK = 4u;
const uint DROPS = 5u;
const uint FLASH = 6u;
const uint FLARE = 7u;
const uint SPRAY = 9u;

// Turns noise against the noise it is added to, so that no grid shows.
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);

// Fine foam: two sizes of noise, 0..1.
float specksOf(vec2 p, float seed) {
  vec2 q = TURN * p;
  return 0.6 * noise(p + seed * 41.0) + 0.4 * noise(q * 2.3 + seed * 23.0);
}

// Clumps of foam in the middle and near the edge, with holes and bright specks.
vec2 foamOf(vec2 p, float seed) {
  float clumps = noise(p * 2.6 + seed * 97.0);
  float r = length(p) + 0.3 * (clumps - 0.5);
  float thick = 0.58 + 0.4 * exp(-10.0 * r * r) + 0.26 * smoothstep(0.35, 0.65, r);
  float cover = thick * (1.0 - smoothstep(0.66, 0.92, r));
  float holes = smoothstep(0.2, 0.7, 0.55 * clumps + 0.45 * noise(p * 6.5 + seed * 41.0));
  float specks = specksOf(p * 11.0, seed);
  float a = cover * holes;
  return vec2(a * (0.7 + 0.75 * specks), a);
}

// A thin net of foam, torn at the edge.
vec2 laceOf(vec2 p, float seed) {
  float r = length(p);
  float bend = noise(p * 2.7 + seed * 61.0);
  vec2 q = TURN * p * 4.0 + bend * 2.2 + seed * 97.0;
  float veins = 1.0 - abs(2.0 * noise(q) - 1.0);
  float fine = 1.0 - abs(2.0 * noise(p * 9.0 + bend * 3.0 + seed * 31.0) - 1.0);
  float net = 0.55 * veins * veins * veins + 0.45 * fine * fine * fine;
  float specks = specksOf(p * 14.0, seed);
  float edge = 1.0 - smoothstep(0.5, 0.95, r + 0.35 * (bend - 0.5));
  float c = edge * (0.08 + net * (0.5 + 0.35 * smoothstep(0.3, 0.7, r)) * (0.35 + 1.1 * specks));
  return vec2(c, edge * 0.3 + 0.5 * c);
}

// Spray thrown up: narrow at its foot, wider and torn at the top.
vec2 plumeOf(vec2 p, float seed) {
  float up = 0.5 * (p.y + 1.0);
  float width = 0.1 + 0.42 * up;
  float across = abs(p.x + 0.25 * (noise(vec2(up * 2.5, seed * 53.0)) - 0.5)) / width;
  float body = (1.0 - smoothstep(0.35, 1.0, across)) * smoothstep(0.03, 0.2, up) * (1.0 - smoothstep(0.55, 0.95, up));
  float torn = noise(vec2(p.x * 6.0, p.y * 2.5) + seed * 97.0);
  float specks = specksOf(vec2(p.x * 12.0, p.y * 7.0), seed);
  float c = body * smoothstep(0.15, 0.75, torn) * (0.45 + 1.1 * specks);
  return vec2(c, body);
}

// A clump of spray in the air: thickest in the middle, torn at the edge.
vec2 sprayOf(vec2 p, float seed) {
  float clumps = noise(p * 3.2 + seed * 97.0);
  float r = length(p) + 0.75 * (clumps - 0.5);
  float body = exp(-3.0 * r * abs(r)) * (1.0 - smoothstep(0.5, 0.95, length(p)));
  float c = body * (0.3 + 1.1 * specksOf(p * 9.0, seed));
  return vec2(0.8 * c, 0.7 * body);
}

// A crest running along x, bent back at its ends.
vec2 waveOf(vec2 p) {
  float x = p.x + 0.45 * p.y * p.y;
  float c = smoothstep(-0.65, 0.1, x) * (1.0 - smoothstep(0.1, 0.4, x)) * (1.0 - smoothstep(0.45, 0.85, abs(p.y)));
  return vec2(0.9 * c, c);
}

// A streak along x, thicker behind.
vec2 streakOf(vec2 p, float seed) {
  float width = 0.05 + 0.2 * (1.0 - smoothstep(-0.8, 0.7, p.x));
  float across = p.y / width;
  float line = exp(-1.5 * across * across) * smoothstep(-1.0, -0.65, p.x) * (1.0 - smoothstep(-0.2, 1.0, p.x));
  float c = line * (0.75 + 0.5 * noise(p * vec2(5.0, 16.0) + seed * 97.0));
  return vec2(c, line);
}

vec2 dropsOf(vec2 p, float seed) {
  float c = smoothstep(0.86, 0.94, noise(p * 7.0 + seed * 97.0)) * (1.0 - smoothstep(0.8, 1.0, length(p)));
  return vec2(c, c);
}

vec2 foamTexel(uint shape, vec2 p, float seed) {
  float r = length(p);
  if (shape == FOAM) return foamOf(p, seed);
  if (shape == LACE) return laceOf(p, seed);
  if (shape == PLUME) return plumeOf(p, seed);
  if (shape == WAVE) return waveOf(p);
  if (shape == STREAK) return streakOf(p, seed);
  if (shape == DROPS) return dropsOf(p, seed);
  if (shape == FLASH) return vec2(1.0 - smoothstep(0.35, 0.92, r), 0.0);
  if (shape == FLARE) return vec2(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r));
  if (shape == SPRAY) return sprayOf(p, seed);
  return vec2(smoothstep(0.4, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r)));
}
