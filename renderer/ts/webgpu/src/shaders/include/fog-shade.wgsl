// Fog of war: how bright the ground is in the view: 1 in line
// of sight, FOG_RADAR in radar (or sonar) cover only, FOG_DARK elsewhere. Read
// from the fog's field (passes/fog.ts: each grid filtered smooth over the cells,
// FOG_TEXELS_PER_CELL texels a cell, a u32 each: the fog shown when the newest
// grid came in, then that grid), bilinear between the four texels around the
// point, blended towards the newest grid by frame.fog.x. Needs `fogField` bound.
const FOG_DARK_AT_DEFAULT = 0.45;
const FOG_RADAR_AT_DEFAULT = 0.65;
const COVERAGE_SIGHT = vec3f(0.25, 1.0, 0.35);
const COVERAGE_RADAR = vec3f(0.3, 0.55, 1.0);
const FOG_PER_CELL = SCENE_FOG_TEXELS_PER_CELL;

fn fogTexel(i: vec2i) -> vec4f {
  let size = vec2i(frame.view.yz) * FOG_PER_CELL;
  let c = clamp(i, vec2i(0), size - 1);
  return unpack4x8unorm(fogField[u32(c.y * size.x + c.x)]);
}

// How far the point is in line of sight (x) and in radar cover (y), 0..1, blended as fogShade's.
fn fogLevels(world: vec2f) -> vec2f {
  let c = world / frame.view.w * f32(FOG_PER_CELL) - 0.5;
  let i = vec2i(floor(c));
  let f = c - floor(c);
  let v = mix(
    mix(fogTexel(i), fogTexel(i + vec2i(1, 0)), f.x),
    mix(fogTexel(i + vec2i(0, 1)), fogTexel(i + vec2i(1, 1)), f.x),
    f.y,
  );
  return vec2f(mix(v.r, v.b, frame.fog.x), mix(v.g, v.a, frame.fog.x));
}

// The darkness at the player's fog strength (frame.ui.w, 1: the defaults).
fn fogDark() -> f32 { return 1.0 - (1.0 - FOG_DARK_AT_DEFAULT) * frame.ui.w; }
fn fogRadar() -> f32 { return 1.0 - (1.0 - FOG_RADAR_AT_DEFAULT) * frame.ui.w; }

fn fogShade(world: vec2f) -> f32 {
  if (frame.view.x == 0.0) { return 1.0; }
  let levels = fogLevels(world);
  return mix(mix(fogDark(), fogRadar(), levels.y), 1.0, levels.x);
}

// The coverage view: the colour dimmed and tinted green where the team sees, blue where only its
// radar does.
fn coverageShade(colour: vec3f, levels: vec2f) -> vec3f {
  let dim = colour * fogDark();
  let tint = mix(COVERAGE_RADAR, COVERAGE_SIGHT, levels.x);
  let lit = colour * 0.55 + tint * 0.45;
  return mix(dim, lit, max(levels.x, levels.y));
}

// A ground colour as the view shows it: in the fog, or in the coverage view.
fn fogged(colour: vec3f, world: vec2f) -> vec3f {
  if (frame.view.x == 0.0) { return colour; }
  if (frame.fog.y == 0.0) { return colour * fogShade(world); }
  return coverageShade(colour, fogLevels(world));
}
