// Soft noise fixed on the ground, for the shaders of the ground.
fn hash(p: vec2f) -> f32 {
  let q = vec2u(vec2i(p) + 32768);
  var h = q.x * 374761393u + q.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}

// Smooth noise, -1 to 1.
fn softNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y) * 2.0 - 1.0;
}
