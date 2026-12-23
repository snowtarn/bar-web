// What moves on a unit under construction, as BAR's unit shader has it (cus_gl4.frag.glsl, "Under
// Construction effect"): a grid of its team's colour in the world, and levels that waver. Both go in
// the last twentieth of its construction.

const GRID = 8.0; // elmos

fn unfinished(built: f32) -> f32 { return smoothstep(0.0, 0.05, 1.0 - built); }

// How much of a grid line is at a place in the world, 0 to 1: a pixel wide, and fading where the grid
// is too fine to see. perPixel: how far the place moves from one pixel to the next.
fn gridLine(place: vec3f, perPixel: vec3f) -> f32 {
  let away = abs(fract(place / GRID - 0.5) - 0.5) * GRID / max(perPixel, vec3f(1e-4));
  // a side that lies in a plane of the grid would be all line
  let lines = select(vec3f(0.0), 1.0 - away, perPixel > vec3f(1e-3));
  let seen = smoothstep(-0.5, 1.0, 1.0 / max(dot(perPixel, vec3f(1.0)), 1e-4));
  return clamp(max(max(lines.x, lines.y), lines.z), 0.0, 1.0) * seen;
}

// The levels of the construction wavering by a noise at a place in the model (not in the low preset).
fn wavering(levels: vec4f, place: vec3f, built: f32) -> vec4f {
  if (!effect(FX_UNIT_STATE_NOISE)) { return levels; }
  let still = spaceNoise(place * 0.1) * 2.0 - 1.0;
  let moving = spaceNoise(place * 0.05 + 31.0) * 2.0 - 1.0;
  let noise = still + moving * sin(frame.shots.x * 0.042342);
  return mix(levels, vec4f(noise), 0.05 * unfinished(built));
}
