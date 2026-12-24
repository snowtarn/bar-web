// The shadows of clouds drifting over the map: soft noise about an eighth of the map wide, moved by the
// simulation's time, seen along the sun's direction, so that a hill and its foot agree.
const CLOUD_DARK = 0.5; // the most sunlight a cloud holds back
const CLOUD_GAP = 1.12; // the sunlight between them, so that the picture stays as bright
const CLOUD_DRIFT = vec2f(1.3, 0.5); // elmos a frame

fn cloudCell(i: vec2f) -> f32 {
  let q = fract(i * vec2f(0.1031, 0.1137));
  let r = q + dot(q, q.yx + 33.33);
  return fract((r.x + r.y) * r.x * 7.13);
}

fn cloudNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(cloudCell(i), cloudCell(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(cloudCell(i + vec2f(0.0, 1.0)), cloudCell(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}

// How much of the sunlight the clouds let through at world point p (1 without the look).
fn cloudLight(p: vec3f) -> f32 {
  if (!look(LOOK_CLOUDS)) { return 1.0; }
  let size = mapSize();
  let width = clamp(min(size.x, size.y) / 8.0, 900.0, 1600.0);
  let above = p.xz - frame.sun.xz / max(frame.sun.y, 0.2) * p.y;
  let q = (above - CLOUD_DRIFT * frame.waterFresnel.z) / width;
  let turned = mat2x2f(0.8, 0.6, -0.6, 0.8) * q;
  let n = 0.62 * cloudNoise(q) + 0.26 * cloudNoise(turned * 2.3 + 17.0) + 0.12 * cloudNoise(q * 5.1 + 5.0);
  return mix(CLOUD_GAP, 1.0 - CLOUD_DARK, smoothstep(0.44, 0.64, n));
}
