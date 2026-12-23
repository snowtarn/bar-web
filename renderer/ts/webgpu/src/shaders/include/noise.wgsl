// Smooth value noise, about 0..1, one hill a unit.
fn cell(i: vec2f) -> f32 {
  return fract(sin(dot(i, vec2f(127.1, 311.7))) * 43758.5453);
}

fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(cell(i), cell(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(cell(i + vec2f(0.0, 1.0)), cell(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
