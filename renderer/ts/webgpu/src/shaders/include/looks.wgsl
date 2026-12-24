// Looks of light and colour being tried out (Quality.look), read by frame.wgsl's hazed() and
// by the ground's, the models' and the water's shaders.
const LOOK_LIGHT = 16u; // warm sun, cool shade
const LOOK_TONE = 32u;  // the picture's tone and colour by the map's
const LOOK_UNITS = 64u; // units stand out
const LOOK_SHADOWS = 128u; // sharper shadows, softer away from what throws them, and shade where things stand

const WARM = vec3f(1.13, 1.01, 0.80);
const COOL = vec3f(0.85, 0.99, 1.24);
const SUN_GAIN = 1.07;
const SHEEN = 0.055;
const CONTRAST = 1.2;

// The sky's light in the shade: blue, and a part of the map's own sky colour.
fn skyTint() -> vec3f {
  let own = frame.sky.rgb / max(dot(frame.sky.rgb, LUMA), 0.05);
  return mix(COOL, clamp(own, vec3f(0.6), vec3f(1.6)), 0.3 * frame.sky.w);
}

// The tint of the sun's light where `sunlight` of it arrives: what is left in a shadow is the sky's.
fn sunTint(sunlight: f32) -> vec3f {
  if (!look(LOOK_LIGHT)) { return vec3f(1.0); }
  return mix(skyTint(), WARM * SUN_GAIN, sunlight);
}

fn ambientTint() -> vec3f {
  if (!look(LOOK_LIGHT)) { return vec3f(1.0); }
  return skyTint();
}

// The sky's sheen where the sun does not reach: it shows on colours that have no blue.
fn skySheen(light: f32) -> vec3f {
  if (!look(LOOK_LIGHT)) { return vec3f(0.0); }
  return skyTint() * SHEEN * (1.0 - clamp(light, 0.0, 1.0));
}

// A colour lifted by the map's tone (map-tone.ts): black, white and the hue stay, the
// contrast grows around the map's own brightness, on an even map more.
fn toned(colour: vec3f) -> vec3f {
  if (!look(LOOK_TONE) || frame.pieces.y == 0.0) { return colour; }
  let peak = mix(dot(colour, LUMA), max(colour.r, max(colour.g, colour.b)), 0.5);
  if (peak <= 1e-4 || peak >= 1.0) { return colour; }
  let lifted = 1.0 - pow(1.0 - peak, frame.pieces.y);
  let away = lifted - frame.pieces.z;
  let steep = lifted + frame.pieces.w * away * select(1.0, 0.45, away < 0.0) * 4.0 * lifted * (1.0 - lifted);
  return colour * clamp(steep, 0.3 * peak, 1.0) / peak;
}

// The ground's colour, lifted: its darker places cooler and its brighter ones warmer than the
// map's middle, a very saturated colour a little calmer and a grey one a little richer.
const DARKER = vec3f(0.91, 1.0, 1.13);
const BRIGHTER = vec3f(1.05, 1.0, 0.92);
fn groundTone(lit: vec3f) -> vec3f {
  if (!look(LOOK_TONE)) { return lit; }
  let colour = lit * frame.haze.w;
  let top = max(colour.r, max(colour.g, colour.b));
  let saturation = (top - min(colour.r, min(colour.g, colour.b))) / max(top, 1e-3);
  let calm = mix(vec3f(dot(colour, LUMA)), colour, 1.2 - 0.38 * smoothstep(0.3, 0.95, saturation));
  let middle = 1.0 - pow(1.0 - frame.pieces.z, 1.0 / max(frame.pieces.y, 1.0)); // before the lift
  let bright = smoothstep(middle * 0.6, middle * 1.4, dot(colour, LUMA));
  return calm * mix(DARKER, BRIGHTER, bright);
}

// The sun's reflection on the ground, mostly in the ground's own colour and bounded: a map whose
// ground reflects widely would turn white where the sun's mirror image is, since the tone lifts it.
const GLEAM_OWN = 0.7;
const GLEAM_MOST = 0.22;
fn calmGleam(gleam: vec3f, ground: vec3f) -> vec3f {
  if (!look(LOOK_TONE)) { return gleam; }
  let own = gleam * mix(vec3f(1.0), ground / max(dot(ground, LUMA), 0.05), GLEAM_OWN);
  return own / (1.0 + max(own.r, max(own.g, own.b)) / GLEAM_MOST);
}
