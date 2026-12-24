// webgpu's include/looks.wgsl: looks of light and colour (Quality.look), read by shared.glsl's
// hazed() and by the ground's, the models' and the water's shaders.
const uint LOOK_LIGHT = 16u; // warm sun, cool shade
const uint LOOK_TONE = 32u;  // the picture's tone and colour by the map's
const uint LOOK_UNITS = 64u; // units stand out
const uint LOOK_SHADOWS = 128u; // sharper shadows, softer away from what throws them, and shade where things stand

const vec3 WARM = vec3(1.13, 1.01, 0.80);
const vec3 COOL = vec3(0.85, 0.99, 1.24);
const float SUN_GAIN = 1.07;
const float SHEEN = 0.055;

// The sky's light in the shade: blue, and a part of the map's own sky colour.
vec3 skyTint() {
  vec3 own = frame.sky.rgb / max(dot(frame.sky.rgb, LUMA), 0.05);
  return mix(COOL, clamp(own, vec3(0.6), vec3(1.6)), 0.3 * frame.sky.w);
}

// The tint of the sun's light where `sunlight` of it arrives: what is left in a shadow is the sky's.
vec3 sunTint(float sunlight) {
  if (!look(LOOK_LIGHT)) return vec3(1.0);
  return mix(skyTint(), WARM * SUN_GAIN, sunlight);
}

vec3 ambientTint() {
  if (!look(LOOK_LIGHT)) return vec3(1.0);
  return skyTint();
}

// The sky's sheen where the sun does not reach: it shows on colours that have no blue.
vec3 skySheen(float light) {
  if (!look(LOOK_LIGHT)) return vec3(0.0);
  return skyTint() * SHEEN * (1.0 - clamp(light, 0.0, 1.0));
}

// A colour lifted by the map's tone (map-tone.ts): black, white and the hue stay, the
// contrast grows around the map's own brightness, on an even map more.
vec3 toned(vec3 colour) {
  if (!look(LOOK_TONE) || frame.pieces.y == 0.0) return colour;
  float peak = mix(dot(colour, LUMA), max(colour.r, max(colour.g, colour.b)), 0.5);
  if (peak <= 1e-4 || peak >= 1.0) return colour;
  float lifted = 1.0 - pow(1.0 - peak, frame.pieces.y);
  float away = lifted - frame.pieces.z;
  float steep = lifted + frame.pieces.w * away * (away < 0.0 ? 0.45 : 1.0) * 4.0 * lifted * (1.0 - lifted);
  return colour * clamp(steep, 0.3 * peak, 1.0) / peak;
}

// The ground's colour, lifted: its darker places cooler and its brighter ones warmer than the
// map's middle, a very saturated colour a little calmer and a grey one a little richer.
const vec3 DARKER = vec3(0.91, 1.0, 1.13);
const vec3 BRIGHTER = vec3(1.05, 1.0, 0.92);
vec3 groundTone(vec3 lit) {
  if (!look(LOOK_TONE)) return lit;
  vec3 colour = lit * frame.haze.w;
  float top = max(colour.r, max(colour.g, colour.b));
  float saturation = (top - min(colour.r, min(colour.g, colour.b))) / max(top, 1e-3);
  vec3 calm = mix(vec3(dot(colour, LUMA)), colour, 1.2 - 0.38 * smoothstep(0.3, 0.95, saturation));
  float middle = 1.0 - pow(1.0 - frame.pieces.z, 1.0 / max(frame.pieces.y, 1.0)); // before the lift
  float bright = smoothstep(middle * 0.6, middle * 1.4, dot(colour, LUMA));
  return calm * mix(DARKER, BRIGHTER, bright);
}

// The sun's reflection on the ground, mostly in the ground's own colour and bounded: a map whose
// ground reflects widely would turn white where the sun's mirror image is, since the tone lifts it.
const float GLEAM_OWN = 0.7;
const float GLEAM_MOST = 0.22;
vec3 calmGleam(vec3 gleam, vec3 ground) {
  if (!look(LOOK_TONE)) return gleam;
  vec3 own = gleam * mix(vec3(1.0), ground / max(dot(ground, LUMA), 0.05), GLEAM_OWN);
  return own / (1.0 + max(own.r, max(own.g, own.b)) / GLEAM_MOST);
}
