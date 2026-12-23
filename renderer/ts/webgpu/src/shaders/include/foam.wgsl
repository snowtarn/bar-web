// What a texture of BAR's water effects gives at p (-1..1 a side, x along the motion): a factor on a
// particle's colour (x) and on its alpha (y). The shapes are the scene's water-particles.ts WaterShape.
const FOAM = 0u;
const LACE = 1u;
const PLUME = 2u;
const WAVE = 3u;
const STREAK = 4u;
const DROPS = 5u;
const FLASH = 6u;
const FLARE = 7u;
const SPRAY = 9u;

// Turns noise against the noise it is added to, so that no grid shows.
const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);

// Fine foam: two sizes of noise, 0..1.
fn specksOf(p: vec2f, seed: f32) -> f32 {
  let q = TURN * p;
  return 0.6 * noise(p + seed * 41.0) + 0.4 * noise(q * 2.3 + seed * 23.0);
}

// Clumps of foam in the middle and near the edge, with holes and bright specks.
fn foamOf(p: vec2f, seed: f32) -> vec2f {
  let clumps = noise(p * 2.6 + seed * 97.0);
  let r = length(p) + 0.3 * (clumps - 0.5);
  let thick = 0.58 + 0.4 * exp(-10.0 * r * r) + 0.26 * smoothstep(0.35, 0.65, r);
  let cover = thick * (1.0 - smoothstep(0.66, 0.92, r));
  let holes = smoothstep(0.2, 0.7, 0.55 * clumps + 0.45 * noise(p * 6.5 + seed * 41.0));
  let specks = specksOf(p * 11.0, seed);
  let a = cover * holes;
  return vec2f(a * (0.7 + 0.75 * specks), a);
}

// A thin net of foam, torn at the edge.
fn laceOf(p: vec2f, seed: f32) -> vec2f {
  let r = length(p);
  let bend = noise(p * 2.7 + seed * 61.0);
  let q = TURN * p * 4.0 + bend * 2.2 + seed * 97.0;
  let veins = 1.0 - abs(2.0 * noise(q) - 1.0);
  let fine = 1.0 - abs(2.0 * noise(p * 9.0 + bend * 3.0 + seed * 31.0) - 1.0);
  let net = 0.55 * veins * veins * veins + 0.45 * fine * fine * fine;
  let specks = specksOf(p * 14.0, seed);
  let edge = 1.0 - smoothstep(0.5, 0.95, r + 0.35 * (bend - 0.5));
  let c = edge * (0.08 + net * (0.5 + 0.35 * smoothstep(0.3, 0.7, r)) * (0.35 + 1.1 * specks));
  return vec2f(c, edge * 0.3 + 0.5 * c);
}

// Spray thrown up: narrow at its foot, wider and torn at the top.
fn plumeOf(p: vec2f, seed: f32) -> vec2f {
  let up = 0.5 * (p.y + 1.0);
  let width = 0.1 + 0.42 * up;
  let across = abs(p.x + 0.25 * (noise(vec2f(up * 2.5, seed * 53.0)) - 0.5)) / width;
  let body = (1.0 - smoothstep(0.35, 1.0, across)) * smoothstep(0.03, 0.2, up) * (1.0 - smoothstep(0.55, 0.95, up));
  let torn = noise(vec2f(p.x * 6.0, p.y * 2.5) + seed * 97.0);
  let specks = specksOf(vec2f(p.x * 12.0, p.y * 7.0), seed);
  let c = body * smoothstep(0.15, 0.75, torn) * (0.45 + 1.1 * specks);
  return vec2f(c, body);
}

// A clump of spray in the air: thickest in the middle, torn at the edge.
fn sprayOf(p: vec2f, seed: f32) -> vec2f {
  let clumps = noise(p * 3.2 + seed * 97.0);
  let r = length(p) + 0.75 * (clumps - 0.5);
  let body = exp(-3.0 * r * abs(r)) * (1.0 - smoothstep(0.5, 0.95, length(p)));
  let c = body * (0.3 + 1.1 * specksOf(p * 9.0, seed));
  return vec2f(0.8 * c, 0.7 * body);
}

// A crest running along x, bent back at its ends.
fn waveOf(p: vec2f) -> vec2f {
  let x = p.x + 0.45 * p.y * p.y;
  let c = smoothstep(-0.65, 0.1, x) * (1.0 - smoothstep(0.1, 0.4, x)) * (1.0 - smoothstep(0.45, 0.85, abs(p.y)));
  return vec2f(0.9 * c, c);
}

// A streak along x, thicker behind.
fn streakOf(p: vec2f, seed: f32) -> vec2f {
  let width = 0.05 + 0.2 * (1.0 - smoothstep(-0.8, 0.7, p.x));
  let across = p.y / width;
  let line = exp(-1.5 * across * across) * smoothstep(-1.0, -0.65, p.x) * (1.0 - smoothstep(-0.2, 1.0, p.x));
  let c = line * (0.75 + 0.5 * noise(p * vec2f(5.0, 16.0) + seed * 97.0));
  return vec2f(c, line);
}

fn dropsOf(p: vec2f, seed: f32) -> vec2f {
  let c = smoothstep(0.86, 0.94, noise(p * 7.0 + seed * 97.0)) * (1.0 - smoothstep(0.8, 1.0, length(p)));
  return vec2f(c, c);
}

fn foamTexel(shape: u32, p: vec2f, seed: f32) -> vec2f {
  let r = length(p);
  switch shape {
    case FOAM: { return foamOf(p, seed); }
    case LACE: { return laceOf(p, seed); }
    case PLUME: { return plumeOf(p, seed); }
    case WAVE: { return waveOf(p); }
    case STREAK: { return streakOf(p, seed); }
    case DROPS: { return dropsOf(p, seed); }
    case FLASH: { return vec2f(1.0 - smoothstep(0.35, 0.92, r), 0.0); }
    case FLARE: { return vec2f(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r)); }
    case SPRAY: { return sprayOf(p, seed); }
    default: { return vec2f(smoothstep(0.4, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r))); }
  }
}
